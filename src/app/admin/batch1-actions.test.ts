import { beforeEach, describe, expect, it, vi } from "vitest";

const st = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, result: {} as Record<string, unknown>, paths: [] as string[] }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => st.paths.push(p) }));
vi.mock("@/features/admin/batch1", () => {
  const f = (name: string) => async (input: unknown) => {
    st.calls.push([name, input]);
    return st.result[name];
  };
  return {
    addAdminSignupAllowlist: f("add"),
    removeAdminSignupAllowlist: f("remove"),
    setAdminInquiryIntake: f("intake"),
    findAdminInquiriesByPhone: f("find"),
    deleteAdminInquiriesByPhone: f("delete"),
  };
});
// ADM-A2: 찾은 상담 가운데 업무실 고객으로 옮긴 것(실패해도 찾기는 그대로)
vi.mock("@/features/admin/inquiry-convert", () => ({
  listConversionsFor: async (ids: string[]) => {
    st.calls.push(["conversions", ids]);
    return st.result.conversions ?? { ok: true, data: [] };
  },
}));

import { addAllowlistAction, deleteByPhoneAction, findByPhoneAction, removeAllowlistAction, setIntakeAction } from "./batch1-actions";

const fd = (o: Record<string, string>) => {
  const d = new FormData();
  for (const [k, v] of Object.entries(o)) d.set(k, v);
  return d;
};

beforeEach(() => {
  st.calls = [];
  st.result = {};
  st.paths = [];
});

describe("관리자 1차 화면 서버 동작(ADMIN-BATCH1-UI-01)", () => {
  it("허용 명단 추가: 새로 추가·이미 있음·이미 가입 안내가 다르다", async () => {
    st.result.add = { ok: true, data: { email: "a@x.kr", added: true, signedUp: false } };
    expect(await addAllowlistAction({}, fd({ email: " A@x.kr ", note: "메모" }))).toMatchObject({ ok: true, message: expect.stringContaining("가입할 수 있습니다") });
    expect(st.calls[0]).toEqual(["add", { email: " A@x.kr ", note: "메모" }]);
    expect(st.paths).toEqual(["/admin"]);
    st.result.add = { ok: true, data: { email: "a@x.kr", added: false, signedUp: false } };
    expect((await addAllowlistAction({}, fd({ email: "a@x.kr" }))).message).toContain("이미 허용 명단에 있습니다");
    st.result.add = { ok: true, data: { email: "a@x.kr", added: true, signedUp: true } };
    expect((await addAllowlistAction({}, fd({ email: "a@x.kr" }))).message).toContain("이미 가입한 계정");
  });

  it("허용 명단 추가 실패는 문구만 돌려주고 새로 고치지 않는다", async () => {
    st.result.add = { ok: false, code: "VALIDATION", message: "이메일 주소 형식을 확인해 주세요." };
    expect(await addAllowlistAction({}, fd({ email: "x" }))).toEqual({ message: "이메일 주소 형식을 확인해 주세요." });
    expect(st.paths).toEqual([]);
  });

  it("허용 명단 빼기: 이미 가입한 계정은 남는다고 알린다", async () => {
    st.result.remove = { ok: true, data: { email: "a@x.kr", signedUp: true } };
    expect((await removeAllowlistAction({}, fd({ email: "a@x.kr" }))).message).toContain("계정은 그대로 남습니다");
    st.result.remove = { ok: true, data: { email: "a@x.kr", signedUp: false } };
    expect((await removeAllowlistAction({}, fd({ email: "a@x.kr" }))).message).toContain("가입할 수 없습니다");
    st.result.remove = { ok: false, code: "NOT_FOUND", message: "허용 명단에 없는 이메일입니다." };
    expect(await removeAllowlistAction({}, fd({ email: "a@x.kr" }))).toEqual({ message: "허용 명단에 없는 이메일입니다." });
  });

  it("접수 설정: 켜기·끄기 값과 판 번호를 그대로 넘긴다", async () => {
    st.result.intake = { ok: true, data: { revision: 3, updatedAt: "t" } };
    const r = await setIntakeAction({}, fd({ enabled: "off", pausedMessage: "쉽니다", fallbackPhone: "02-1234-5678", fallbackEmail: "", revision: "2" }));
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("껐습니다") });
    expect(st.calls[0]).toEqual(["intake", { enabled: false, pausedMessage: "쉽니다", fallbackPhone: "02-1234-5678", fallbackEmail: "", expectedRevision: 2 }]);
    expect(st.paths).toEqual(["/admin/settings", "/admin/ops"]);
  });

  it("접수 설정: 켜기·끄기를 안 고르면 서버를 부르지 않는다, 판이 다르면 충돌 문구", async () => {
    expect(await setIntakeAction({}, fd({ revision: "1" }))).toEqual({ errors: { enabled: "접수 켜기·끄기를 골라 주세요." } });
    expect(st.calls).toEqual([]);
    st.result.intake = { ok: false, code: "CONFLICT", message: "다른 관리자가 먼저 설정을 바꿨습니다." };
    expect(await setIntakeAction({}, fd({ enabled: "on", revision: "1" }))).toEqual({ message: "다른 관리자가 먼저 설정을 바꿨습니다." });
  });

  it("전화번호 찾기·삭제: 결과를 넘기고, 충돌이면 conflict=true", async () => {
    st.result.find = { ok: true, data: [{ id: "i1", refCode: "R1", createdAt: "t", status: "new", companyName: "회사" }] };
    expect(await findByPhoneAction("010-1234-5678")).toEqual({ ok: true, rows: [{ id: "i1", refCode: "R1", createdAt: "t", status: "new", companyName: "회사", convertedClient: null }] });
    // 옮긴 상담이면 고객을 붙인다(QA-ADM-B3A2-01 O1). 확인에 실패해도 찾기 결과는 그대로
    st.result.conversions = { ok: true, data: [{ inquiryId: "i1", clientId: "c1", clientName: "옮긴 고객" }] };
    expect(await findByPhoneAction("010-1234-5678")).toMatchObject({ ok: true, rows: [{ id: "i1", convertedClient: { id: "c1", name: "옮긴 고객" } }] });
    st.result.conversions = { ok: false, code: "ERROR", message: "x" };
    expect(await findByPhoneAction("010-1234-5678")).toMatchObject({ ok: true, rows: [{ id: "i1", convertedClient: null }] });
    st.result.conversions = undefined;
    st.result.find = { ok: false, code: "VALIDATION", message: "전화번호를 숫자 8~15자리로 입력해 주세요." };
    expect(await findByPhoneAction("1")).toEqual({ ok: false, message: "전화번호를 숫자 8~15자리로 입력해 주세요." });

    st.result.delete = { ok: true, data: { refCodes: ["R1"] } };
    expect(await deleteByPhoneAction({ phone: "01012345678", ids: ["i1"], reason: "본인 요청" })).toEqual({ ok: true, refCodes: ["R1"] });
    expect(st.calls.at(-1)).toEqual(["delete", { phone: "01012345678", ids: ["i1"], reason: "본인 요청" }]);
    expect(st.paths).toEqual(["/admin/inquiries"]);
    st.result.delete = { ok: false, code: "CONFLICT", message: "그사이 상담 목록이 바뀌었습니다." };
    expect(await deleteByPhoneAction({ phone: "01012345678", ids: ["i1"], reason: "" })).toEqual({ ok: false, message: "그사이 상담 목록이 바뀌었습니다.", conflict: true });
    st.result.delete = { ok: false, code: "ERROR", message: "x" };
    expect((await deleteByPhoneAction({ phone: "01012345678", ids: ["i1"], reason: "" })) as { conflict: boolean }).toMatchObject({ conflict: false });
  });
});
