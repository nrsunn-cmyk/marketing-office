import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin", useSearchParams: () => new URLSearchParams() }));

const { AdminGroupButtons, AdminSubnavProvider, isSubnavCurrent, SUBNAV_GROUPS, subnavGroupOf } = await import("./admin-subnav");

/** ADMIN-TOP-TOOLS-SUBTAB-01 주소 → 2줄째 묶음, 주 메뉴 단추 */
describe("관리자 2줄째 서브 바", () => {
  it("주소마다 기본 묶음: 대시보드 하위 8곳 → dashboard, 도구 6종 → analysis·publish, 나머지 → 없음", () => {
    for (const p of ["/admin", "/admin/settings", "/admin/legal", "/admin/ops", "/admin/audit", "/admin/usage", "/admin/p3", "/admin/p4"]) expect(subnavGroupOf(p)).toBe("dashboard");
    for (const p of ["/admin/autokit/image", "/admin/autokit/audio", "/admin/autokit/video/new"]) expect(subnavGroupOf(p)).toBe("analysis");
    for (const p of ["/admin/autokit/threads", "/admin/autokit/insta/x", "/admin/autokit/blog"]) expect(subnavGroupOf(p)).toBe("publish");
    for (const p of ["/admin/inquiries", "/admin/projects", "/admin/works", "/admin/dev-docs", "/admin/accounts/1", "/clients", "/admin/autokit", null]) expect(subnavGroupOf(p)).toBeNull();
  });

  it("현재 화면 판정: 업무실 계정만 쿼리를 본다", () => {
    expect(isSubnavCurrent("/admin?view=accounts", "/admin", true)).toBe(true);
    expect(isSubnavCurrent("/admin?view=accounts", "/admin", false)).toBe(false);
    expect(isSubnavCurrent("/admin/ops", "/admin/ops", false)).toBe(true);
    expect(isSubnavCurrent("/admin/ops", null, false)).toBe(false);
    expect(isSubnavCurrent("/admin/autokit/threads", "/admin/autokit/threads/dashboard", false)).toBe(true);
    expect(isSubnavCurrent("/admin/autokit/blog", "/admin/autokit/blogger", false)).toBe(false);
  });

  it("AI 사용량·비용과 중복 「대시보드」는 메뉴에 없다(주인님 삭제 지시, 주소는 유지)", () => {
    const all = Object.values(SUBNAV_GROUPS).flatMap((g) => g.items.map((i) => i.href + i.label));
    expect(all.join()).not.toMatch(/usage|AI 사용량|대시보드/);
  });

  it("「분석도구」「SNS·블로그」는 단추(aria-expanded·aria-controls), 도구 화면이면 그 단추만 열림", () => {
    const html = renderToString(createElement(AdminSubnavProvider, null, createElement(AdminGroupButtons, { pathname: "/admin/autokit/insta" })));
    expect(html.match(/<button[^>]*type="button"[^>]*>/g)).toHaveLength(2);
    expect(html.match(/aria-controls="admin-tools-subbar"/g)).toHaveLength(2);
    expect(html).toMatch(/<button(?=[^>]*aria-expanded="true")[^>]*>.*?SNS·블로그<\/button>/);
    expect(html).toMatch(/<button(?=[^>]*aria-expanded="false")[^>]*>.*?분석도구<\/button>/);
    const plain = renderToString(createElement(AdminGroupButtons, { pathname: "/admin/settings" }));
    expect(plain.match(/aria-expanded="false"/g)).toHaveLength(2);
  });
});
