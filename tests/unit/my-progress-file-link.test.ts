import { beforeEach, expect, it, vi } from "vitest";

/** FLOW-D-MY-FILE-LINK-01: 로그인 고객 파일 받기 서버 함수. DB 확인은 tests/db/client-accounts.test.ts */
const M = vi.hoisted(() => ({ rpc: vi.fn(), maker: vi.fn(), sign: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: M.rpc }) }));
vi.mock("@/server/supabase/service-storage", () => ({ serviceSignedUrlMaker: M.maker }));
const { myProgressFileLink } = await import("@/features/client-accounts/server");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
beforeEach(() => {
  vi.resetAllMocks();
  M.maker.mockResolvedValue(M.sign);
  M.sign.mockResolvedValue("https://storage.example/x?token=t&download=");
  M.rpc.mockResolvedValue({ data: { ok: true, storage_key: "p/a.png", file_name: "시안.png" }, error: null });
});

it("스위치가 꺼졌거나 값이 잘못되면 DB 를 부르지 않는다", async () => {
  expect(await myProgressFileLink("x", B)).toMatchObject({ ok: false, reason: "not_found" });
  M.maker.mockResolvedValue(null);
  expect(await myProgressFileLink(A, B)).toMatchObject({ ok: false, reason: "unavailable" });
  expect(M.rpc).not.toHaveBeenCalled();
});

it("DB 가 확인한 파일 하나만 5분 링크로 만든다", async () => {
  expect(await myProgressFileLink(A, B)).toMatchObject({ ok: true, fileName: "시안.png", expiresIn: 300 });
  expect(M.rpc).toHaveBeenCalledWith("client_progress_file", { p_inquiry_id: A, p_item_id: B });
  expect(M.sign).toHaveBeenCalledWith("client-progress", "p/a.png", 300);
});

it("DB 가 거절하면 링크를 만들지 않고, 오류 원문은 기록에 남기지 않는다", async () => {
  for (const [error, reason] of [["NOT_FOUND", "not_found"], ["NOT_CLIENT", "not_client"], ["SUSPENDED", "suspended"]]) {
    M.rpc.mockResolvedValue({ data: { ok: false, error }, error: null });
    expect(await myProgressFileLink(A, B)).toMatchObject({ ok: false, reason });
  }
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  M.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "비밀 원문" } });
  expect(await myProgressFileLink(A, B)).toMatchObject({ ok: false, reason: "error" });
  expect(JSON.stringify(log.mock.calls)).not.toContain("비밀 원문");
  expect(M.sign).not.toHaveBeenCalled();
});
