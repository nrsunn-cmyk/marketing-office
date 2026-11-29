import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** ADM-A1 서버 함수: 입력 검사·RPC 인자·결과 변환·오류 숨김(가짜 클라이언트). DB 규칙은 tests/db/inquiry-notes.test.ts */
const st = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args?: Record<string, unknown> }>,
  result: {} as Record<string, { data: unknown; error: unknown }>,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      st.calls.push({ fn, args });
      return st.result[fn] ?? { data: null, error: null };
    },
  }),
}));
const m = await import("./inquiry-notes");

const ID = "11111111-1111-4111-8111-111111111111";
let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  st.calls.length = 0;
  st.result = {};
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errSpy.mockRestore());

describe("날짜 검사", () => {
  it("실제 있는 날만 받는다", () => {
    expect(m.isIsoDate("2026-11-30")).toBe(true);
    expect(m.isIsoDate("2028-02-29")).toBe(true);
    for (const v of ["2026-02-30", "2026-13-01", "2026-1-1", "", "2026-11-30T00:00", null, 20261130]) expect(m.isIsoDate(v)).toBe(false);
  });
});

describe("메모·연락일 읽기", () => {
  it("RPC 인자와 결과 변환", async () => {
    st.result.admin_public_inquiry_followup = {
      data: { nextContactOn: "2026-12-01", notes: [{ id: "n1", body: "통화함", createdAt: "2026-11-30T01:00:00Z", authorEmail: "a@example.test" }, { id: "n2", body: "x", createdAt: "t", authorEmail: null }] },
      error: null,
    };
    expect(await m.getInquiryFollowup(ID)).toEqual({
      ok: true,
      data: {
        nextContactOn: "2026-12-01",
        notes: [
          { id: "n1", body: "통화함", createdAt: "2026-11-30T01:00:00Z", authorEmail: "a@example.test" },
          { id: "n2", body: "x", createdAt: "t", authorEmail: null },
        ],
      },
    });
    expect(st.calls).toEqual([{ fn: "admin_public_inquiry_followup", args: { p_inquiry_id: ID } }]);
  });
  it("id 형식이 틀리면 DB 를 부르지 않고 NOT_FOUND", async () => {
    expect((await m.getInquiryFollowup("x")).ok).toBe(false);
    expect(st.calls).toEqual([]);
  });
  it("비관리자는 NOT_FOUND(관리자 화면을 숨김), 모르는 오류는 코드만 기록", async () => {
    st.result.admin_public_inquiry_followup = { data: null, error: { code: "42501", message: "FORBIDDEN: 관리자만" } };
    expect(await m.getInquiryFollowup(ID)).toEqual({ ok: false, code: "NOT_FOUND", message: "페이지를 찾을 수 없습니다." });
    st.result.admin_public_inquiry_followup = { data: null, error: { code: "XX000", message: "비밀 메모 본문이 든 오류" } };
    expect(await m.getInquiryFollowup(ID)).toMatchObject({ ok: false, code: "ERROR" });
    expect(errSpy).toHaveBeenLastCalledWith("[getInquiryFollowup]", "XX000");
  });
});

describe("메모 더하기", () => {
  it("앞뒤 공백을 떼고 보낸다", async () => {
    st.result.admin_add_public_inquiry_note = { data: [{ id: "n9", created_at: "2026-11-30T02:00:00Z" }], error: null };
    expect(await m.addInquiryNote({ inquiryId: ID, body: "  다음 주 견적  " })).toEqual({ ok: true, data: { id: "n9", createdAt: "2026-11-30T02:00:00Z" } });
    expect(st.calls[0]).toEqual({ fn: "admin_add_public_inquiry_note", args: { p_inquiry_id: ID, p_body: "다음 주 견적" } });
  });
  it("빈 메모·1000자 넘는 메모는 DB 를 부르지 않는다(이모지는 한 글자로 센다)", async () => {
    expect(await m.addInquiryNote({ inquiryId: ID, body: "   " })).toEqual({ ok: false, code: "VALIDATION", message: "메모 내용을 입력해 주세요." });
    expect(await m.addInquiryNote({ inquiryId: ID, body: "가".repeat(1001) })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls).toEqual([]);
    st.result.admin_add_public_inquiry_note = { data: [{ id: "n", created_at: "t" }], error: null };
    expect((await m.addInquiryNote({ inquiryId: ID, body: "😀".repeat(1000) })).ok).toBe(true);
  });
  it("줄바꿈 CRLF·CR 은 LF 하나로 세고 보낸다(QA-ADM-A1-NOTES-01 D1)", async () => {
    expect(m.normalizeNoteBody(" a\r\nb\rc\n ")).toBe("a\nb\nc");
    st.result.admin_add_public_inquiry_note = { data: [{ id: "n", created_at: "t" }], error: null };
    expect((await m.addInquiryNote({ inquiryId: ID, body: `${"가".repeat(998)}\r\n나` })).ok).toBe(true);
    expect(st.calls[0]!.args!.p_body).toBe(`${"가".repeat(998)}\n나`);
  });
  it("지워진 상담은 NOT_FOUND 안내, DB 검사 문구는 그대로", async () => {
    st.result.admin_add_public_inquiry_note = { data: null, error: { code: "P0002", message: "NOT_FOUND: 상담 접수를 찾을 수 없습니다" } };
    expect(await m.addInquiryNote({ inquiryId: ID, body: "a" })).toEqual({ ok: false, code: "NOT_FOUND", message: "상담 접수를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다." });
    st.result.admin_add_public_inquiry_note = { data: null, error: { code: "22023", message: "VALIDATION: 메모는 1000자 이하로 입력해 주세요" } };
    expect(await m.addInquiryNote({ inquiryId: ID, body: "a" })).toEqual({ ok: false, code: "VALIDATION", message: "메모는 1000자 이하로 입력해 주세요." });
  });
});

describe("메모 지우기", () => {
  it("RPC 인자와 결과, id 형식이 틀리면 DB 를 부르지 않는다", async () => {
    st.result.admin_delete_public_inquiry_note = { data: [{ id: "22222222-2222-4222-8222-222222222222", inquiry_id: ID }], error: null };
    expect(await m.deleteInquiryNote("22222222-2222-4222-8222-222222222222")).toEqual({ ok: true, data: { id: "22222222-2222-4222-8222-222222222222", inquiryId: ID } });
    expect(st.calls).toEqual([{ fn: "admin_delete_public_inquiry_note", args: { p_note_id: "22222222-2222-4222-8222-222222222222" } }]);
    expect(await m.deleteInquiryNote("x")).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(st.calls).toHaveLength(1);
  });
  it("이미 지워졌으면 메모 안내, 비관리자는 NOT_FOUND(화면 숨김)", async () => {
    st.result.admin_delete_public_inquiry_note = { data: null, error: { code: "P0002", message: "NOT_FOUND: 메모를 찾을 수 없습니다" } };
    expect(await m.deleteInquiryNote(ID)).toEqual({ ok: false, code: "NOT_FOUND", message: "메모를 찾을 수 없습니다. 이미 지워졌을 수 있습니다." });
    st.result.admin_delete_public_inquiry_note = { data: null, error: { code: "42501", message: "FORBIDDEN" } };
    expect(await m.deleteInquiryNote(ID)).toEqual({ ok: false, code: "NOT_FOUND", message: "페이지를 찾을 수 없습니다." });
  });
});

describe("다음 연락일", () => {
  it("정하기·지우기 인자", async () => {
    expect(await m.setInquiryNextContact({ inquiryId: ID, date: "2026-12-01", expected: null })).toEqual({ ok: true, data: { nextContactOn: "2026-12-01" } });
    expect(await m.setInquiryNextContact({ inquiryId: ID, date: null, expected: "2026-12-01" })).toEqual({ ok: true, data: { nextContactOn: null } });
    expect(st.calls.map((c) => c.args)).toEqual([
      { p_inquiry_id: ID, p_date: "2026-12-01", p_expected: null },
      { p_inquiry_id: ID, p_date: null, p_expected: "2026-12-01" },
    ]);
  });
  it("날짜 형식이 틀리면 DB 를 부르지 않는다, 충돌은 새로 고침 안내", async () => {
    expect(await m.setInquiryNextContact({ inquiryId: ID, date: "2026-02-30", expected: null })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await m.setInquiryNextContact({ inquiryId: ID, date: null, expected: "어제" })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls).toEqual([]);
    st.result.admin_set_public_inquiry_next_contact = { data: null, error: { code: "P0001", message: "CONFLICT: 다른 관리자가" } };
    expect(await m.setInquiryNextContact({ inquiryId: ID, date: "2026-12-01", expected: null })).toEqual({
      ok: false,
      code: "CONFLICT",
      message: "다른 관리자가 먼저 다음 연락일을 바꿨습니다. 새로 고친 뒤 다시 시도해 주세요.",
    });
  });
});

describe("오늘 연락할 상담", () => {
  it("목록 열 변환 + 연락일·메모 수, limit 은 1~200", async () => {
    st.result.admin_list_public_inquiries_due = {
      data: [
        {
          id: ID, ref_code: "ND-261130-AAAAAA", created_at: "c", status: "contacted", company_name: "합성", contact_name: "담당", phone: "010",
          services: ["logo"], other_service: null, message: "m", reference_url: null, desired_timeline: null, budget_range: null,
          privacy_consent_at: "p", consent_version: "v", status_changed_at: null, updated_at: "u", next_contact_on: "2026-11-29", note_count: 3,
        },
      ],
      error: null,
    };
    const r = await m.listDueInquiries(5000);
    expect(r.ok && r.data[0]).toMatchObject({ id: ID, status: "contacted", serviceLabels: ["로고 제작"], nextContactOn: "2026-11-29", noteCount: 3 });
    expect(st.calls[0]).toEqual({ fn: "admin_list_public_inquiries_due", args: { p_limit: 200 } });
  });
});
