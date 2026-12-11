import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * ADMIN-404-01: Proxy 의 관리자 화면 404. Supabase 클라이언트를 흉내 낸다.
 * - 비로그인 → 지금처럼 /login 으로(307)
 * - 로그인 + 관리자 아님·확인 오류 → 404(쿠키 그대로)
 * - 로그인 + 관리자 → 통과
 * - /admin* 가 아닌 경로는 관리자 확인 RPC 를 부르지 않는다(요청마다 RPC 가 늘지 않음)
 */
const S = vi.hoisted(() => ({ sub: null as string | null, email: undefined as string | undefined, whoami: { data: false as unknown, error: null as unknown }, rpcCalls: [] as string[], setCookie: false }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_u: string, _k: string, opt: { cookies: { setAll: (c: Array<{ name: string; value: string; options?: object }>, h?: Record<string, string>) => void } }) => ({
    auth: {
      async getClaims() {
        // 세션 갱신 흉내: 쿠키를 새로 실어 보낸다
        if (S.setCookie) opt.cookies.setAll([{ name: "sb-x-auth-token", value: "새값", options: { path: "/" } }]);
        return { data: S.sub ? { claims: { sub: S.sub, email: S.email } } : null };
      },
    },
    async rpc(fn: string) {
      S.rpcCalls.push(fn);
      return S.whoami;
    },
  }),
}));

const { proxy } = await import("@/proxy");
const req = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:1");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "공개키");
  Object.assign(S, { sub: null, email: undefined, whoami: { data: false, error: null }, rpcCalls: [], setCookie: false });
});

describe("Proxy 관리자 화면 404", () => {
  it("비로그인 /admin → /login 으로(H1: 돌아갈 주소 next 포함), 관리자 확인 RPC 없음", async () => {
    const r = await proxy(req("/admin"));
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe("http://localhost:3000/login?next=%2Fadmin");
    expect(S.rpcCalls).toEqual([]);
  });

  it("로그인 + 관리자 아님 → /admin·/admin/usage·/admin/p3 모두 404, 앱 not-found 화면으로 rewrite, 갱신 쿠키 실림", async () => {
    S.sub = "u1";
    S.setCookie = true;
    for (const p of ["/admin", "/admin/usage", "/admin/p3", "/admin/audit?x=1"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(404);
      // 앱의 not-found 화면을 그리도록 없는 내부 주소로 rewrite(QA-ADMIN-404-01 D1). 주소창 주소는 그대로
      expect(new URL(r.headers.get("x-middleware-rewrite") ?? "").pathname, p).toBe("/_admin-not-found");
      expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      expect(r.headers.get("cache-control")).toBe("private, no-store");
      expect(r.cookies.get("sb-x-auth-token")?.value).toBe("새값");
    }
    expect(S.rpcCalls).toEqual(["admin_whoami", "admin_whoami", "admin_whoami", "admin_whoami"]);
  });

  it("관리자 확인 RPC 오류·true 아닌 값 → 404(관리자 화면을 보여 주지 않는 쪽)", async () => {
    S.sub = "u1";
    for (const w of [{ data: null, error: { message: "boom" } }, { data: null, error: null }, { data: "true", error: null }, { data: 1, error: null }]) {
      S.whoami = w;
      expect((await proxy(req("/admin"))).status).toBe(404);
    }
  });

  it("로그인 + 관리자 → 통과(다음 단계로), 페이지 가드는 그대로", async () => {
    S.sub = "admin";
    S.whoami = { data: true, error: null };
    const r = await proxy(req("/admin/usage"));
    expect(r.status).toBe(200);
    expect(r.headers.get("x-middleware-next")).toBe("1");
  });

  it("관리자 화면이 아닌 경로는 RPC 를 부르지 않는다(/administrator·/projects·/ 포함)", async () => {
    S.sub = "u1";
    for (const p of ["/", "/projects/abc", "/administrator", "/adminx", "/tasks/1"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(200);
    }
    expect(S.rpcCalls).toEqual([]);
  });
});

/** ADMIN-LOGIN-NEXT-IMPL-01(H1): 비로그인 보호 경로 → /login?next=… (허용 경로·GET/HEAD 만) */
describe("Proxy 로그인 돌아갈 주소(next)", () => {
  const U = "11111111-1111-4111-8111-111111111111";
  const loc = (r: Response) => new URL(r.headers.get("location") ?? "");

  it("비로그인 GET /admin/inquiries?id=… → /login?next=(원래 주소), 갱신 쿠키 실림, RPC 없음", async () => {
    S.setCookie = true;
    const r = await proxy(req(`/admin/inquiries?id=${U}`));
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe(`http://localhost:3000/login?next=%2Fadmin%2Finquiries%3Fid%3D${U}`);
    expect(loc(r).searchParams.get("next")).toBe(`/admin/inquiries?id=${U}`);
    expect(r.cookies.get("sb-x-auth-token")?.value).toBe("새값");
    expect(S.rpcCalls).toEqual([]);
  });

  it("업무실 경로도 next 를 넘긴다(HEAD 포함)", async () => {
    for (const [p, method] of [[`/projects/${U}/execution`, "GET"], ["/workspace", "HEAD"], [`/tasks/${U}`, "GET"], ["/settings", "GET"]] as const) {
      const r = await proxy(new NextRequest(new URL(p, "http://localhost:3000"), { method }));
      expect(loc(r).pathname, p).toBe("/login");
      expect(loc(r).searchParams.get("next"), p).toBe(p);
    }
  });

  it("서버 액션 POST 는 next 를 붙이지 않는다", async () => {
    const r = await proxy(new NextRequest(new URL("/admin/inquiries", "http://localhost:3000"), { method: "POST" }));
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("허용 목록 밖·우회 경로는 next 없이 /login(지금과 같음)", async () => {
    for (const p of ["/setup", "/reset-password", "/admin/..//evil.com", "/admin/%2e%2e//evil.com", "/admin/evil.com"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(307);
      expect(loc(r).pathname, p).toBe("/login");
      expect(loc(r).searchParams.has("next"), p).toBe(false);
      expect(loc(r).host, p).toBe("localhost:3000");
    }
  });

  it("공개 경로(/login?next=…·/·/auth/…)는 그대로 통과한다(되돌이 없음)", async () => {
    for (const p of ["/login?next=%2Fadmin", "/", "/auth/callback?code=x", "/signup"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(200);
    }
  });

  it("알림 주기 재발송 주소는 로그인 검사 없이 라우트로 간다(라우트가 CRON_SECRET 으로 막음, QA-ADM-A3-NOTIFY-01 D1). 비슷한 다른 주소는 그대로 /login", async () => {
    expect((await proxy(req("/api/notify/dispatch"))).status).toBe(200);
    for (const p of ["/api/notify/dispatch/x", "/api/notify", "/api/other"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(307);
    }
  });

  it("SEO-10-FOUNDATION-01: /robots.txt·/sitemap.xml 은 비로그인 GET 으로 통과(RPC 없음). 비슷한 다른 주소는 그대로 /login", async () => {
    for (const p of ["/robots.txt", "/sitemap.xml"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(200);
      expect(r.headers.get("x-middleware-next"), p).toBe("1");
    }
    for (const p of ["/robots.txt/x", "/sitemap.xml/x", "/sitemap-0.xml", "/robots"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(307);
    }
    expect(S.rpcCalls).toEqual([]);
  });

  it("고객 진행 조회 /progress 는 로그인 없이 연다(CLIENT-PROGRESS-FRONT-01). 비슷한 다른 주소는 그대로 /login", async () => {
    expect((await proxy(req("/progress"))).status).toBe(200);
    expect((await proxy(req("/progress?ref=ND-261201-ABCDEF"))).status).toBe(200);
    for (const p of ["/progress/x", "/progresses", "/admin/progress"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(307);
    }
  });

  it("/privacy·/terms 는 로그인 없이 연다(LEGAL-PRIVACY-TERMS-FE-01). 비슷한 주소는 그대로 /login", async () => {
    for (const p of ["/privacy", "/terms", "/privacy?x=1"]) expect((await proxy(req(p))).status, p).toBe(200);
    for (const p of ["/privacy/x", "/terms/x", "/termsx", "/privacyx", "/admin/terms"]) expect((await proxy(req(p))).status, p).toBe(307);
  });

  it("공개 포트폴리오 /works·/works/<slug> 는 로그인 없이 연다(FLOW-B-FE-01). 더 깊은 주소·비슷한 주소는 그대로 /login", async () => {
    for (const p of ["/works", "/works/acme-home"]) expect((await proxy(req(p))).status, p).toBe(200);
    for (const p of ["/works/a/b", "/worksx", "/admin/works"]) expect((await proxy(req(p))).status, p).toBe(307);
  });
});

describe("Proxy 고객 영역 가르기(FLOW-D D2)", () => {
  const T = "a".repeat(43);
  beforeEach(() => vi.stubEnv("ALLOWED_USER_EMAILS", "staff@example.com"));
  const path = (r: Response) => new URL(r.headers.get("location") ?? "http://x/none").pathname;

  it("비로그인: /join/<토큰>·/my/login 은 열리고 /my 아래는 /my/login 으로", async () => {
    for (const p of [`/join/${T}`, "/my/login", "/my/forgot-password"]) expect((await proxy(req(p))).status, p).toBe(200);
    for (const p of ["/my", "/my/x", "/my/reset-password"]) expect(path(await proxy(req(p))), p).toBe("/my/login");
    for (const p of ["/join", `/join/${T}/x`, "/myx"]) expect(path(await proxy(req(p))), p).toBe("/login");
  });

  it("고객: 업무 화면은 /my 로(갱신 쿠키 실림), 고객·공개·정지 화면은 통과, 관리자 화면은 404", async () => {
    Object.assign(S, { sub: "c1", email: "client@example.com", setCookie: true });
    for (const p of ["/workspace", "/projects/abc", "/setup"]) {
      const r = await proxy(req(p));
      expect(path(r), p).toBe("/my");
      expect(r.cookies.get("sb-x-auth-token")?.value).toBe("새값");
    }
    for (const p of ["/my", "/my/login", `/join/${T}`, "/", "/progress", "/suspended"]) expect((await proxy(req(p))).status, p).toBe(200);
    expect((await proxy(req("/admin"))).status).toBe(404);
    // 404 는 내부 주소로 rewrite 되고, 그 요청이 proxy 를 다시 거친다(QA-FLOWD-MY-03 F1)
    expect((await proxy(req("/_admin-not-found"))).status).toBe(200);
  });

  it("업무 계정은 그대로(대소문자 무시)", async () => {
    Object.assign(S, { sub: "u1", email: "Staff@Example.com" });
    for (const p of ["/workspace", "/my"]) expect((await proxy(req(p))).status, p).toBe(200);
  });
});
