import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/** ADM-B3 관리자 명단: 서버 함수 변환·오류 숨김, 화면(읽기만·추가/삭제 없음) — 합성 데이터 */
const st = vi.hoisted(() => ({ result: { data: null as unknown, error: null as null | { code?: string; message: string } } }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: async () => st.result }) }));
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => true, countAdminNewPublicInquiries: async () => ({ ok: true, data: 0 }) }));
vi.mock("../admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { listAdminMembers } = await import("@/features/admin/batch1");
const { AdminList } = await import("./admin-list");

describe("listAdminMembers", () => {
  it("열 변환(이메일 없을 수 있음), 비관리자는 NOT_FOUND", async () => {
    st.result = { data: [{ email: "a@example.test", note: "주", added_at: "2026-11-01T00:00:00Z", last_sign_in_at: null, is_me: true }, { email: null, note: null, added_at: "t", last_sign_in_at: "s", is_me: false }], error: null };
    expect(await listAdminMembers()).toEqual({
      ok: true,
      data: [
        { email: "a@example.test", note: "주", addedAt: "2026-11-01T00:00:00Z", lastSignInAt: null, isMe: true },
        { email: null, note: null, addedAt: "t", lastSignInAt: "s", isMe: false },
      ],
    });
    st.result = { data: null, error: { code: "42501", message: "FORBIDDEN" } };
    expect(await listAdminMembers()).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});

describe("AdminList 화면", () => {
  it("명수·나 표시·계정 없음, 추가·삭제 단추나 폼이 없다", () => {
    const html = renderToString(
      createElement(AdminList, {
        rows: [
          { email: "a@example.test", note: "<b>주</b>", addedAt: "2026-11-01T00:00:00Z", lastSignInAt: null, isMe: true },
          { email: null, note: null, addedAt: "2026-11-02T00:00:00Z", lastSignInAt: null, isMe: false },
        ],
      }),
    );
    expect(html).toContain("관리자 명단<!-- --> 2명");
    expect(html).toContain("a@example.test<!-- --> (나)");
    expect(html).toContain("(계정 없음)");
    expect(html).toContain("&lt;b&gt;주&lt;/b&gt;");
    expect(html).not.toMatch(/<form|<button/);
    expect(html).toContain("SQL Editor");
  });
  it("못 불러오면 오류 안내", () => {
    expect(renderToString(createElement(AdminList, { rows: null }))).toContain("관리자 명단을 불러오지 못했습니다");
  });
});
