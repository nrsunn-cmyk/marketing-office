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
const req = (path: string, method = "GET") => new NextRequest(`http://localhost:3000${path}`, { method, headers: { cookie } });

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

it("저장 요청(POST)은 5초가 지나도 끊지 않는다(쓰던 글 보존, QA-HANG-GUARD-01 H1). HEAD 는 끊는다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const wait = new Promise<string>((r) => setTimeout(r, 6500, "기다리는 중"));
  const state = (path: string, method: string) => Promise.race([proxy(req(path, method)).then((r) => r.status), wait]);
  expect(await Promise.all([state("/clients", "POST"), state("/admin/works", "POST"), state("/", "POST"), state("/clients", "HEAD")]))
    .toEqual(["기다리는 중", "기다리는 중", "기다리는 중", 503]);
}, 20_000);

it("저장 요청 중 인증이 6초 늦으면 기다렸다가 통과시키고, 갱신된 로그인 쿠키를 싣는다", async () => {
  const user = { id: "u1", aud: "authenticated" };
  const fresh = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64({ alg: "HS256" })}.${b64({ sub: "u1", exp: fresh })}.abcd`; // HS256 은 라이브러리가 /user 로 확인한다
  vi.stubGlobal("fetch", async (u: string) => {
    if (String(u).includes("/token")) await new Promise((r) => setTimeout(r, 6000));
    return Response.json(String(u).includes("/token") ? { access_token: token, refresh_token: "새것", token_type: "bearer", expires_in: 3600, expires_at: fresh, user } : user);
  });
  const t = Date.now();
  const r = await proxy(req("/clients", "POST"));
  expect(Date.now() - t).toBeGreaterThan(5900);
  expect([r.status, r.headers.get("location"), r.headers.get("x-middleware-next")]).toEqual([200, null, "1"]);
  const saved = r.cookies.getAll().map((c) => c.value).join("").replace(/^base64-/, "");
  expect(JSON.parse(Buffer.from(saved, "base64url").toString())).toMatchObject({ access_token: token, refresh_token: "새것" });
}, 20_000);
