import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const M = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: M.rpc }), createSupabaseAnonClient: async () => ({ rpc: M.rpc }) }));
const { getAdminBusinessInfo, getPublicBusinessInfo, saveBusinessInfo } = await import("./server");

const row = { company_name: "합성 상회", ceo_name: "김합성", business_number: "123-45-67890", address: "서울 합성구", phone: null, email: "help@example.test" };
beforeEach(() => M.rpc.mockReset());

it("공개 조회: 공개 전이면 null, 빈 연락처는 null", async () => {
  M.rpc.mockResolvedValueOnce({ data: null, error: null });
  expect(await getPublicBusinessInfo()).toEqual({ ok: true, data: null });
  M.rpc.mockResolvedValueOnce({ data: { ...row, phone: "" }, error: null });
  expect(await getPublicBusinessInfo()).toEqual({ ok: true, data: { companyName: "합성 상회", ceoName: "김합성", businessNumber: "123-45-67890", address: "서울 합성구", phone: null, email: "help@example.test" } });
  expect(M.rpc).toHaveBeenCalledWith("public_business_info");
});

it("관리자 읽기와 저장: 칸 이름을 맞추고, DB 오류를 화면 문구로 바꾼다", async () => {
  M.rpc.mockResolvedValueOnce({ data: { ...row, published: false, revision: 3, updated_at: "2026-12-14T00:00:00Z", provisional: true }, error: null });
  expect(await getAdminBusinessInfo()).toMatchObject({ ok: true, data: { companyName: "합성 상회", phone: null, published: false, revision: 3, provisional: true } });
  const input = { companyName: "a", ceoName: "b", businessNumber: "1234567890", address: "c", phone: "", email: "", published: true, revision: 3 };
  M.rpc.mockResolvedValueOnce({ data: 4, error: null });
  expect(await saveBusinessInfo(input)).toEqual({ ok: true, data: 4 });
  expect(M.rpc).toHaveBeenLastCalledWith("admin_save_business_info", { p_company_name: "a", p_ceo_name: "b", p_business_number: "1234567890", p_address: "c", p_phone: "", p_email: "", p_published: true, p_revision: 3 });
  M.rpc.mockResolvedValueOnce({ data: null, error: { code: "22023", message: "VALIDATION: 사업자등록번호는 숫자 10자리로 입력해 주세요" } });
  expect(await saveBusinessInfo(input)).toMatchObject({ ok: false, code: "VALIDATION", message: "사업자등록번호는 숫자 10자리로 입력해 주세요." });
  M.rpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "CONFLICT: 다른 곳에서 먼저 고쳤습니다" } });
  expect(await saveBusinessInfo(input)).toMatchObject({ ok: false, code: "CONFLICT" });
  M.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "FORBIDDEN: 관리자만" } });
  expect(await getAdminBusinessInfo()).toMatchObject({ ok: false, code: "NOT_FOUND" });
});
