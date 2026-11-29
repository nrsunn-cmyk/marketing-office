import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** ADM-A5 일부 서버 함수: 입력 검사·RPC 인자·오류 숨김(가짜 클라이언트). DB 규칙은 tests/db/inquiry-search.test.ts */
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
      return st.result[fn] ?? { data: [], error: null };
    },
  }),
}));
const m = await import("./inquiry-search");

let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  st.calls.length = 0;
  st.result = {};
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errSpy.mockRestore());

describe("입력 검사(DB 와 같은 규칙)", () => {
  it("맞는 조건", () => {
    expect(m.inquirySearchError({ q: "꽃집" })).toBeNull();
    expect(m.inquirySearchError({ from: "2025-01-01", to: "2026-01-01" })).toBeNull();
    expect(m.inquirySearchError({ q: "가".repeat(50) })).toBeNull();
  });
  it("틀린 조건", () => {
    expect(m.inquirySearchError({ q: "  " })).toBe("검색어나 기간을 하나 이상 입력해 주세요.");
    expect(m.inquirySearchError({ q: "가".repeat(51) })).toBe("검색어는 50자 이하로 입력해 주세요.");
    expect(m.inquirySearchError({ from: "2026-02-30" })).toBe("날짜 형식이 올바르지 않습니다.");
    expect(m.inquirySearchError({ from: "2026-11-02", to: "2026-11-01" })).toBe("기간은 시작일이 끝일보다 앞서야 합니다.");
    expect(m.inquirySearchError({ from: "2025-01-01", to: "2026-01-02" })).toBe("기간은 최대 366일입니다.");
  });
  it("조건 있음 판정", () => {
    expect(m.hasInquirySearch({ q: " ", from: "", to: "" })).toBe(false);
    expect(m.hasInquirySearch({ to: "2026-11-30" })).toBe(true);
  });
});

describe("검색", () => {
  it("RPC 인자(공백 뗌·빈 값 null·limit 1~200), 다음 쪽 커서", async () => {
    st.result.admin_search_public_inquiries = {
      data: [{ id: "i1", ref_code: "ND-261130-AAAAAA", created_at: "2026-11-30T01:00:00.123456+00:00", status: "new", company_name: "c", contact_name: "n", phone: "p", services: [], message: "m", privacy_consent_at: "x", consent_version: "v", updated_at: "u" }],
      error: null,
    };
    const r = await m.searchAdminPublicInquiries({ q: "  꽃집 ", from: "", to: "2026-11-30", status: "new", limit: 1 });
    expect(st.calls[0]).toEqual({
      fn: "admin_search_public_inquiries",
      args: { p_q: "꽃집", p_from: null, p_to: "2026-11-30", p_status: "new", p_limit: 1, p_before_created: null, p_before_id: null },
    });
    expect(r.ok && r.data.next).toEqual({ beforeCreated: "2026-11-30T01:00:00.123456+00:00", beforeId: "i1" });
  });
  it("틀린 조건은 DB 를 부르지 않는다", async () => {
    expect(await m.searchAdminPublicInquiries({ q: "" })).toEqual({ ok: false, code: "VALIDATION", message: "검색어나 기간을 하나 이상 입력해 주세요." });
    expect(st.calls).toEqual([]);
  });
  it("비관리자는 NOT_FOUND, 모르는 오류는 코드만 기록(검색어 없음)", async () => {
    st.result.admin_search_public_inquiries = { data: null, error: { code: "42501", message: "FORBIDDEN" } };
    expect(await m.searchAdminPublicInquiries({ q: "김합성" })).toEqual({ ok: false, code: "NOT_FOUND", message: "페이지를 찾을 수 없습니다." });
    st.result.admin_search_public_inquiries = { data: null, error: { code: "XX000", message: "김합성 오류" } };
    expect(await m.searchAdminPublicInquiries({ q: "김합성" })).toMatchObject({ ok: false, code: "ERROR" });
    expect(errSpy).toHaveBeenLastCalledWith("[searchAdminPublicInquiries]", "XX000");
  });
});
