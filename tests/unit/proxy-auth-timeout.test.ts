import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

/** 인증 서버가 멈췄을 때(HANG-GUARD-01). Supabase 라이브러리는 진짜를 쓰고 fetch 만 멈춘다 */
const calls: string[] = [];
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const expired = Math.floor(Date.now() / 1000) - 60;
const cookie = `sb-auth-auth-token=base64-${b64({
  access_token: `${b64({ alg: "ES256", kid: "k" })}.${b64({ sub: "u1", exp: expired })}.x`,
  refresh_token: "합성", token_type: "bearer", expires_in: 3600, expires_at: expired, user: { id: "u1" },
})}`;
const req = (path: string) => new NextRequest(`http://localhost:3000${path}`, { headers: { cookie } });

beforeEach(() => {
  calls.length = 0;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://auth.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "공개키");
  vi.stubGlobal("fetch", (u: string, init?: RequestInit) => {
    calls.push(String(u));
    return new Promise((_, no) => init?.signal?.addEventListener("abort", () => no(init.signal!.reason)));
  });
});
afterEach(() => vi.unstubAllGlobals());

it("업무 화면은 503 안내, 공개 화면은 그대로 열고, 로그인 쿠키는 지우지 않는다", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const t = Date.now();
  const [work, pub] = await Promise.all([proxy(req("/workspace")), proxy(req("/"))]);
  expect(Date.now() - t).toBeLessThan(7000);
  expect(calls[0]).toContain("/token?grant_type=refresh_token");
  expect([work.status, pub.status]).toEqual([503, 200]);
  expect(work.headers.get("retry-after")).toBe("10");
  expect(await work.text()).toContain("잠시 후 다시");
  for (const r of [work, pub]) expect(r.headers.get("set-cookie")).toBeNull();
  expect(log.mock.calls).toEqual([["[proxy]", "AUTH_TIMEOUT"], ["[proxy]", "AUTH_TIMEOUT"]]);
}, 20_000);
