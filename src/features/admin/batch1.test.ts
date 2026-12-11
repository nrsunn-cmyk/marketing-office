import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** ADMIN-BATCH1-BACKEND-01 서버 함수: 입력 검사·RPC 인자·결과 변환·오류 숨김(가짜 클라이언트). DB 규칙은 tests/db/admin-batch1.test.ts */
const st = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args?: Record<string, unknown> }>,
  result: {} as Record<string, { data: unknown; error: unknown }>,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
vi.mock("@/server/supabase/server", () => ({
  ...Object.fromEntries(
    ["createSupabaseServerClient", "createSupabaseAnonClient"].map((name) => [
      name,
      async () => ({
        rpc: async (fn: string, args?: Record<string, unknown>) => {
          st.calls.push({ fn, args });
          return st.result[fn] ?? { data: null, error: null };
        },
      }),
    ]),
  ),
}));
const m = await import("./batch1");
const pub = await import("@/features/public-inquiries/server");

const KEY = "a".repeat(64);
const fpOf = (k: string) => createHmac("sha256", k).update("ops_status_fingerprint", "utf8").digest("hex").slice(0, 12);
let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  st.calls.length = 0;
  st.result = {};
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  errSpy.mockRestore();
  vi.unstubAllEnvs();
});

describe("공통 오류 처리", () => {
  it("FORBIDDEN·권한 거절은 NOT_FOUND 로 숨긴다", async () => {
    st.result.admin_ops_status = { data: null, error: { code: "42501", message: "FORBIDDEN: 관리자만 볼 수 있습니다" } };
    expect(await m.getAdminOpsStatus()).toEqual({ ok: false, code: "NOT_FOUND", message: "페이지를 찾을 수 없습니다." });
  });
  it("VALIDATION 은 칸 이름을 떼고 문구만, 모르는 오류는 ERROR·서버 기록에는 코드만", async () => {
    st.result.admin_add_signup_allowlist = { data: null, error: { code: "22023", message: "VALIDATION: note: 메모는 200자 이하로 입력해 주세요" } };
    expect(await m.addAdminSignupAllowlist({ email: "a@b.co" })).toMatchObject({ code: "VALIDATION", message: "메모는 200자 이하로 입력해 주세요." });
    st.result.admin_add_signup_allowlist = { data: null, error: { code: "XX000", message: "boom secret@x.com" } };
    expect(await m.addAdminSignupAllowlist({ email: "a@b.co" })).toMatchObject({ code: "ERROR" });
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("secret@x.com");
  });
});

describe("ADM-A4 접수 설정", () => {
  it("읽기: 칸 이름 변환", async () => {
    st.result.admin_get_inquiry_intake = { data: [{ intake_enabled: false, paused_message: "휴무", fallback_phone: "02-1", fallback_email: null, revision: 4, updated_at: "t" }], error: null };
    expect(await m.getAdminInquiryIntake()).toEqual({ ok: true, data: { enabled: false, pausedMessage: "휴무", fallbackPhone: "02-1", fallbackEmail: null, revision: 4, updatedAt: "t" } });
  });
  it("끌 때 연락처가 없으면 DB 를 부르지 않는다. 앞뒤 공백·빈칸은 null 로 보낸다", async () => {
    expect(await m.setAdminInquiryIntake({ enabled: false, fallbackPhone: "  ", expectedRevision: 1 })).toMatchObject({ code: "VALIDATION" });
    expect(await m.setAdminInquiryIntake({ enabled: true, pausedMessage: "가".repeat(201), expectedRevision: 1 })).toMatchObject({ code: "VALIDATION" });
    expect(st.calls).toEqual([]);
    st.result.admin_set_inquiry_intake = { data: [{ revision: 2, updated_at: "t2" }], error: null };
    expect(await m.setAdminInquiryIntake({ enabled: false, pausedMessage: " 휴무 ", fallbackPhone: " 02-123-4567 ", fallbackEmail: "", expectedRevision: 1 })).toEqual({ ok: true, data: { revision: 2, updatedAt: "t2" } });
    expect(st.calls[0]).toEqual({ fn: "admin_set_inquiry_intake", args: { p_enabled: false, p_paused_message: "휴무", p_fallback_phone: "02-123-4567", p_fallback_email: null, p_expected_revision: 1 } });
  });
  it("CONFLICT 는 새로 고침 안내", async () => {
    st.result.admin_set_inquiry_intake = { data: null, error: { code: "P0001", message: "CONFLICT: 다른 관리자가" } };
    expect(await m.setAdminInquiryIntake({ enabled: true, expectedRevision: 1 })).toMatchObject({ code: "CONFLICT" });
    expect(await m.setAdminInquiryIntake({ enabled: true, expectedRevision: 0 })).toMatchObject({ code: "CONFLICT" });
  });
  it("공개 상태: 읽기 실패·빈 결과는 켜짐으로 본다", async () => {
    st.result.public_inquiry_intake_status = { data: [{ intake_enabled: false, paused_message: "", fallback_phone: "02-123-4567", fallback_email: "a@b.co" }], error: null };
    expect(await pub.getPublicInquiryIntake()).toEqual({ enabled: false, pausedMessage: null, fallbackPhone: "02-123-4567", fallbackEmail: "a@b.co" });
    st.result.public_inquiry_intake_status = { data: null, error: { code: "x", message: "down" } };
    expect(await pub.getPublicInquiryIntake()).toEqual(pub.PUBLIC_INQUIRY_INTAKE_OPEN);
  });
  it("접수 중 INTAKE_CLOSED 는 unavailable + 쉬는 중 안내", () => {
    expect(pub.submitErrorFromDb({ code: "P0001", message: "INTAKE_CLOSED: 지금은 온라인 상담 접수를 받지 않습니다" })).toEqual({
      ok: false,
      reason: "unavailable",
      message: "지금은 온라인 상담 접수를 잠시 쉬고 있습니다. 안내된 연락처로 문의해 주세요.",
    });
  });
});

describe("ADM-B1 가입 허용 명단", () => {
  it("형식이 틀린 이메일은 DB 를 부르지 않는다", async () => {
    for (const e of ["", "abc", "a@b", "a b@c.co", "a@b.co,c@d.co"]) expect(await m.addAdminSignupAllowlist({ email: e })).toMatchObject({ code: "VALIDATION" });
    expect(await m.removeAdminSignupAllowlist({ email: "x" })).toMatchObject({ code: "VALIDATION" });
    expect(st.calls).toEqual([]);
  });
  it("소문자·공백 정리해서 보내고 결과를 바꾼다", async () => {
    st.result.admin_add_signup_allowlist = { data: [{ email: "a@b.co", added: false, signed_up: true }], error: null };
    expect(await m.addAdminSignupAllowlist({ email: " A@B.CO ", note: " 메모 " })).toEqual({ ok: true, data: { email: "a@b.co", added: false, signedUp: true } });
    expect(st.calls[0]!.args).toEqual({ p_email: "a@b.co", p_note: "메모" });
  });
  it("삭제: 없는 이메일은 NOT_FOUND 안내", async () => {
    st.result.admin_remove_signup_allowlist = { data: null, error: { code: "P0002", message: "NOT_FOUND: 허용 명단에 없는 이메일입니다" } };
    expect(await m.removeAdminSignupAllowlist({ email: "a@b.co" })).toEqual({ ok: false, code: "NOT_FOUND", message: "허용 명단에 없는 이메일입니다." });
  });
});

describe("ADM-C1 운영 상태판", () => {
  const raw = (fp: string | null) => ({
    checked_at: "now",
    migrations: { count: 51, latest: "20261129001000" },
    schedule_runner: { installed: true, runner_active: true, last_run_at: "t", last_status: "succeeded", failed_24h: 0 },
    schedules: { waiting: 2, overdue_10min: 1, due: 0 },
    inquiry_signing: { db_key_present: fp !== null, fingerprint: fp },
    inquiry_intake: { enabled: false, has_fallback: true, updated_at: "u" },
    public_inquiries: { new: 3, total: 9, last_received_at: null },
    accounts: { users: 4, admins: 1, allowlist_pending: 2 },
  });
  it("키 일치: 같으면 true, 다르면 false, 서버 키가 없으면 null — 키 값은 결과에 없다", () => {
    expect(m.toOpsStatus(raw(fpOf(KEY)), KEY).inquirySigning).toEqual({ dbKeyPresent: true, appKeyPresent: true, keysMatch: true });
    expect(m.toOpsStatus(raw(fpOf(KEY)), "b".repeat(64)).inquirySigning.keysMatch).toBe(false);
    expect(m.toOpsStatus(raw(fpOf(KEY)), "").inquirySigning).toEqual({ dbKeyPresent: true, appKeyPresent: false, keysMatch: null });
    expect(m.toOpsStatus(raw(null), KEY).inquirySigning).toEqual({ dbKeyPresent: false, appKeyPresent: true, keysMatch: null });
    expect(JSON.stringify(m.toOpsStatus(raw(fpOf(KEY)), KEY))).not.toContain(KEY);
  });
  it("칸 변환·스키마가 없는 곳", () => {
    const s = m.toOpsStatus(raw(null), "");
    expect(s).toMatchObject({
      migrations: { count: 51, latest: "20261129001000" },
      scheduleRunner: { installed: true, active: true, lastStatus: "succeeded", failed24h: 0 },
      schedules: { waiting: 2, overdue10min: 1, due: 0 },
      inquiryIntake: { enabled: false, hasFallback: true },
      publicInquiries: { new: 3, total: 9, lastReceivedAt: null },
      accounts: { users: 4, admins: 1, allowlistPending: 2 },
    });
    expect(m.toOpsStatus({ ...raw(null), migrations: null, schedule_runner: { installed: false } }, "")).toMatchObject({ migrations: null, scheduleRunner: { installed: false } });
  });
  it("getAdminOpsStatus 는 서버 환경 변수 키로 대조한다", async () => {
    vi.stubEnv("PUBLIC_INQUIRY_SIGNING_KEY", ` ${KEY} `);
    st.result.admin_ops_status = { data: raw(fpOf(KEY)), error: null };
    const r = await m.getAdminOpsStatus();
    expect(r.ok && r.data.inquirySigning.keysMatch).toBe(true);
  });
});

describe("ADM-F1 전화번호 일괄 삭제", () => {
  const id1 = "00000000-0000-4000-8000-000000000001";
  const id2 = "00000000-0000-4000-8000-000000000002";
  it("찾기: 숫자만 보내고 결과를 바꾼다. 형식 오류는 DB 를 부르지 않는다", async () => {
    expect(await m.findAdminInquiriesByPhone("010-12")).toMatchObject({ code: "VALIDATION" });
    expect(st.calls).toEqual([]);
    st.result.admin_find_public_inquiries_by_phone = { data: [{ id: id1, ref_code: "ND-1", created_at: "t", status: "new", company_name: "합성" }], error: null };
    expect(await m.findAdminInquiriesByPhone(" 010-1234-5678 ")).toEqual({ ok: true, data: [{ id: id1, refCode: "ND-1", createdAt: "t", status: "new", companyName: "합성" }] });
    expect(st.calls[0]!.args).toEqual({ p_phone: "01012345678" });
  });
  it("삭제: 빈 목록·잘못된 id·긴 사유는 DB 를 부르지 않는다", async () => {
    expect(await m.deleteAdminInquiriesByPhone({ phone: "01012345678", ids: [] })).toMatchObject({ code: "VALIDATION" });
    expect(await m.deleteAdminInquiriesByPhone({ phone: "01012345678", ids: [id1, "x"] })).toMatchObject({ code: "VALIDATION" });
    expect(await m.deleteAdminInquiriesByPhone({ phone: "01012345678", ids: [id1], reason: "가".repeat(201) })).toMatchObject({ code: "VALIDATION" });
    expect(st.calls).toEqual([]);
  });
  it("삭제: 인자·결과, CONFLICT 는 다시 찾기 안내", async () => {
    st.result.admin_delete_public_inquiries_by_phone = { data: [{ id: id1, ref_code: "ND-1" }, { id: id2, ref_code: "ND-2" }], error: null };
    expect(await m.deleteAdminInquiriesByPhone({ phone: "010-1234-5678", ids: [id1, id2, id1], reason: " 요청 " })).toEqual({ ok: true, data: { refCodes: ["ND-1", "ND-2"] } });
    expect(st.calls[0]!.args).toEqual({ p_phone: "01012345678", p_expected_ids: [id1, id2], p_reason: "요청" });
    st.result.admin_delete_public_inquiries_by_phone = { data: null, error: { code: "P0001", message: "CONFLICT: 그사이" } };
    expect(await m.deleteAdminInquiriesByPhone({ phone: "01012345678", ids: [id1] })).toEqual({ ok: false, code: "CONFLICT", message: "그사이 상담 목록이 바뀌었습니다. 다시 찾은 뒤 삭제해 주세요." });
  });
});
