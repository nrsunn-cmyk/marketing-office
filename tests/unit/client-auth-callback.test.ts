import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** FLOW-D D2: 메일 링크 콜백의 고객·업무 구분 */
const M = vi.hoisted(() => ({ verifyOtp: vi.fn(), signOut: vi.fn() }));
const me = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ getSignedInHome: async () => "/workspace" }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: M }) }));
vi.mock("@/features/client-accounts/server", () => ({ myClientAccount: me }));
const { GET } = await import("@/app/auth/callback/route");

const T = "a".repeat(43);
const go = async (email: string, q: string) => {
  M.verifyOtp.mockResolvedValue({ data: { user: { email } }, error: null });
  return (await GET(new NextRequest(`http://localhost:3000/auth/callback?token_hash=h&${q}`))).headers.get("location")?.replace("http://localhost:3000", "");
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
  vi.stubEnv("ALLOWED_USER_EMAILS", "staff@example.com");
});

it("고객: 초대 주소면 로그인을 살려 보내고, 토큰 없는 가입 확인은 로그아웃하고 고객 로그인으로", async () => {
  expect(await go("c@example.com", `type=signup&next=/join/${T}`)).toBe(`/join/${T}`);
  expect(M.signOut).not.toHaveBeenCalled();
  expect(await go("c@example.com", "type=signup&next=/")).toBe("/my/login?confirmed=1");
  expect(M.signOut).toHaveBeenCalledTimes(1);
});

it("재설정 링크: 확인된 고객만 고객용 화면으로, 아니거나 정지·확인 실패면 로그아웃하고 거절", async () => {
  const q = "type=recovery&next=/reset-password";
  me.mockResolvedValue({ client: true, suspended: false });
  expect(await go("c@example.com", q)).toBe("/my/reset-password");
  expect(M.signOut).not.toHaveBeenCalled();
  for (const v of [{ client: false, suspended: false }, { client: true, suspended: true }, null]) {
    me.mockResolvedValue(v);
    expect(await go("c@example.com", q)).toBe("/login?error=not_allowed");
  }
  expect(M.signOut).toHaveBeenCalledTimes(3);
});

it("그 밖의 허용 밖 이메일은 지금처럼 거절, 업무 계정은 그대로", async () => {
  for (const n of ["/", "/workspace", "/my", "/join/short", `/join/${T}/x`, `/join/${T}?x=1`, `//evil.example/join/${T}`])
    expect(await go("x@example.com", `type=recovery&next=${encodeURIComponent(n)}`), n).toBe("/login?error=not_allowed");
  expect(M.signOut).toHaveBeenCalledTimes(7);
  expect(await go("staff@example.com", "type=signup&next=/")).toBe("/workspace");
  expect(await go("staff@example.com", "type=recovery&next=/reset-password")).toBe("/reset-password");
});
