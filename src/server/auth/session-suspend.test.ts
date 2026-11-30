import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** ADM-B2 계정 이용 정지: 로그인 확인이 정지 계정을 정지 안내로 보내는지, 관리자 서버 함수·화면(가짜 클라이언트) */
const st = vi.hoisted(() => ({
  claims: { sub: "u1", email: "user@example.test" } as Record<string, unknown> | null,
  suspended: { data: false as unknown, error: null as null | { code?: string; message: string } },
  rpc: { data: null as unknown, error: null as null | { code?: string; message: string } },
  calls: [] as Array<[string, Record<string, unknown> | undefined]>,
}));
vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(f: T) => f }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
class Redirect extends Error {
  constructor(public to: string) {
    super("NEXT_REDIRECT");
  }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => false, countAdminNewPublicInquiries: async () => ({ ok: true, data: 0 }) }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getClaims: async () => ({ data: st.claims ? { claims: st.claims } : null, error: null }) },
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      st.calls.push([fn, args]);
      return fn === "my_account_suspended" ? st.suspended : st.rpc;
    },
  }),
}));
vi.mock("@/app/admin/admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("@/app/ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("@/app/_components/action-form", async () => {
  const { createElement: h } = await import("react");
  return { ActionForm: ({ submitLabel, children }: { submitLabel: string; children?: unknown }) => h("form", null, children as never, h("button", { type: "submit" }, submitLabel)) };
});

const S = await import("./session");
const F = await import("@/features/admin/suspend");
const A = await import("@/app/admin/suspend-actions");
const { AccountSuspendSection } = await import("@/app/admin/account-suspend");
const Page = (await import("@/app/suspended/page")).default;

const catchRedirect = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof Redirect) return e.to;
    throw e;
  }
};
beforeEach(() => {
  vi.stubEnv("ALLOWED_USER_EMAILS", "user@example.test");
  st.claims = { sub: "u1", email: "user@example.test" };
  st.suspended = { data: false, error: null };
  st.rpc = { data: null, error: null };
  st.calls = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("로그인 확인", () => {
  it("정지가 아니면 그대로", async () => {
    expect(await S.getSessionUser()).toEqual({ userId: "u1", email: "user@example.test" });
    expect(await S.requireUser()).toEqual({ userId: "u1", email: "user@example.test" });
  });
  it("정지면 사용자 없음, requireUser 는 /suspended 로(로그인 화면이 아니다 — 되돌이 없음)", async () => {
    st.suspended = { data: true, error: null };
    expect(await S.getSessionUser()).toBeNull();
    expect(await catchRedirect(S.requireUser())).toBe("/suspended");
  });
  it("비로그인·허용 안 된 이메일은 지금처럼 /login, 정지 확인을 부르지 않는다", async () => {
    st.claims = null;
    expect(await catchRedirect(S.requireUser())).toBe("/login");
    st.claims = { sub: "u2", email: "x@example.test" };
    expect(await catchRedirect(S.requireUser())).toBe("/login");
    expect(st.calls).toEqual([]);
  });
  it("API 사전 요청 함수가 거절(ACCOUNT_SUSPENDED)하면 정지로 본다", async () => {
    st.suspended = { data: null, error: { code: "42501", message: "ACCOUNT_SUSPENDED: 이용이 정지된 계정입니다" } };
    expect(await catchRedirect(S.requireUser())).toBe("/suspended");
  });
  it("정지 확인 오류는 정지 아님으로(코드만 기록, DB RLS 가 한 번 더 막는다)", async () => {
    st.suspended = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await S.getSessionUser()).toMatchObject({ userId: "u1" });
    expect(console.error).toHaveBeenCalledWith("[getSessionState]", "XX000");
  });
});

describe("관리자 서버 함수·동작", () => {
  it("정지: 입력 검사, RPC 인자, 관리자 정지 거절 문구", async () => {
    expect(await F.suspendAccount({ email: "nope", reason: "" })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await F.suspendAccount({ email: "a@x.kr", reason: "가".repeat(201) })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls).toEqual([]);
    st.rpc = { data: { userId: "u9" }, error: null };
    expect(await A.suspendAccountAction({}, fdOf({ email: " a@x.kr ", reason: " 사유 " }))).toMatchObject({ ok: true });
    expect(st.calls[0]).toEqual(["admin_suspend_account", { p_email: "a@x.kr", p_reason: "사유" }]);
    st.rpc = { data: null, error: { code: "22023", message: "VALIDATION: 관리자 계정은 정지할 수 없습니다" } };
    expect(await A.suspendAccountAction({}, fdOf({ email: "a@x.kr" }))).toEqual({ message: "관리자 계정은 정지할 수 없습니다." });
  });
  it("재개: id 형식, NOT_FOUND 문구, 비관리자 숨김", async () => {
    expect(await F.resumeAccount("x")).toMatchObject({ ok: false, code: "NOT_FOUND" });
    st.rpc = { data: null, error: { code: "P0002", message: "NOT_FOUND: 정지된 계정이 아닙니다" } };
    expect(await A.resumeAccountAction({}, fdOf({ userId: "11111111-1111-4111-8111-111111111111" }))).toEqual({ message: "정지된 계정이 아닙니다." });
    st.rpc = { data: null, error: { code: "42501", message: "FORBIDDEN" } };
    expect(await F.listSuspensions()).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});

describe("화면", () => {
  it("정지 구역: 안내(자료 보관·관리자 제외), 목록과 다시 허용", () => {
    const html = renderToString(
      createElement(AccountSuspendSection, {
        rows: [{ userId: "u1", email: "user@example.test", reason: "<b>사유</b>", suspendedAt: "2026-11-30T01:00:00Z", suspendedBy: "admin@example.test" }],
        suspend: async () => ({}),
        resume: async () => ({}),
      }),
    );
    for (const t of ["계정 이용 정지<!-- --> 1명", "자료는 지우지 않고 보관", "관리자 계정은 정지할 수 없습니다", "&lt;b&gt;사유&lt;/b&gt;", "admin@example.test", 'name="userId" value="u1"', "다시 허용"]) expect(html).toContain(t);
  });
  it("정지 안내 화면: 자료 보관·관리자 문의·로그아웃(POST)", () => {
    const html = renderToString(createElement(Page));
    expect(html).toContain("이용이 정지된 계정입니다");
    expect(html).toContain("지우지 않고 그대로 보관");
    expect(html).toContain('action="/auth/signout" method="post"');
  });
});

function fdOf(o: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
}
