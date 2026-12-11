import { beforeEach, expect, it, vi } from "vitest";

/** QA-FLOWD-MY-01 D1: 정지 계정은 RPC 가 모두 오류로 거절된다. 일반 오류(null)와 나눈다 */
const M = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: M.rpc }) }));
const { myClientAccount, myProgress } = await import("@/features/client-accounts/server");

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => { vi.restoreAllMocks(); log = vi.spyOn(console, "error").mockImplementation(() => {}); });

it("정지 오류는 정지로, 고객 자료는 주지 않는다", async () => {
  M.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "ACCOUNT_SUSPENDED: 이용이 정지된 계정입니다" } });
  expect(await myClientAccount()).toEqual({ client: false, displayName: null, suspended: true });
  expect(log).not.toHaveBeenCalled();
  expect(await myProgress()).toMatchObject({ ok: false, reason: "suspended" });
});

it("다른 오류는 지금처럼 null", async () => {
  for (const message of ["permission denied", "오류 ACCOUNT_SUSPENDED: 아님", ""]) {
    M.rpc.mockResolvedValue({ data: null, error: { code: "42501", message } });
    expect(await myClientAccount()).toBeNull();
  }
  expect(log).toHaveBeenCalledTimes(3);
});
