import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { isAdmin } from "@/features/admin/server";
import { AppNav } from "./app-nav";
import { NavLinks } from "./nav-links";

vi.mock("@/features/admin/server", () => ({ isAdmin: vi.fn(), countAdminNewPublicInquiries: vi.fn(async () => ({ ok: false })) }));
vi.mock("@/server/auth/session", () => ({ getSessionUser: vi.fn(async () => ({ userId: "u1", email: "owner.very.long.address@nadaum.co.kr" })) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/workspace", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));

async function renderNav(showDevelopmentDocs: boolean) {
  const stream = await renderToReadableStream(createElement(AppNav, { showDevelopmentDocs }));
  await stream.allReady;
  return new Response(stream).text();
}

async function renderLinks(pathname: string, adminConsole: boolean) {
  const stream = await renderToReadableStream(createElement(NavLinks, { pathname, adminConsole }));
  await stream.allReady;
  return new Response(stream).text();
}

it("업무실에서는 관리자에게만 개발 문서 관리 메뉴를 표시한다", async () => {
  vi.mocked(isAdmin).mockResolvedValue(false);
  expect(await renderNav(true)).not.toContain('href="/admin/dev-docs"');

  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav(true);
  expect(html).toContain('href="/admin/dev-docs"');
  expect(html).toContain("개발 문서 관리");
  expect(await renderNav(false)).not.toContain('href="/admin/dev-docs"');
});

it("ADMIN-NAV-IDENTITY-01: 관리자에게만 「설정」 왼쪽에 「관리자 / 이메일」, 전체 이메일은 글자와 title 에 남긴다", async () => {
  vi.mocked(isAdmin).mockResolvedValue(false);
  const normal = await renderNav(false);
  expect(normal).not.toContain("관리자</strong>");
  expect(normal).not.toContain("owner.very.long.address@nadaum.co.kr");

  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav(false);
  expect(html).toContain("<strong>관리자</strong>");
  expect(html).toContain(">owner.very.long.address@nadaum.co.kr</span>");
  expect(html).toContain('title="관리자 owner.very.long.address@nadaum.co.kr"');
  expect(html).toContain("text-overflow:ellipsis");
  // 「설정」 링크보다 앞(왼쪽)
  expect(html.indexOf("<strong>관리자</strong>")).toBeLessThan(html.indexOf('href="/settings"'));
});

it("관리자 머리글용 나다움 로고와 배지는 관리자 홈에 연결한다", async () => {
  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav(false);
  expect(html).toMatch(/href="\/admin"[^>]*>.*?nadaum-logo\.svg.*?관리자 콘솔<\/span><\/a>/);
  expect(html).toContain("마케팅 업무실");
});

it("관리자 대시보드 하위 화면은 상단 대시보드 메뉴 하나만 현재 페이지로 표시한다", async () => {
  for (const pathname of ["/admin", "/admin/settings", "/admin/legal", "/admin/ops", "/admin/audit", "/admin/usage", "/admin/p3", "/admin/p4"]) {
    const html = await renderLinks(pathname, true);
    expect(html).toMatch(/<a(?=[^>]*href="\/admin")(?=[^>]*aria-current="page")[^>]*>/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  }
});

it("관리자가 아닌 화면과 비대시보드 관리자 화면은 기존 메뉴 현재 위치만 표시한다", async () => {
  const project = await renderLinks("/projects/123", false);
  expect(project).toMatch(/<a(?=[^>]*href="\/projects")(?=[^>]*aria-current="page")[^>]*>/);
  expect(project.match(/aria-current="page"/g)).toHaveLength(1);

  const adminTool = await renderLinks("/admin/projects", true);
  expect(adminTool).not.toContain('aria-current="page"');
});

it("ADMIN-TOP-TOOLS-SUBTAB-01: 관리자 콘솔 주 메뉴는 견적 현황 → 분석도구 → SNS·블로그 → 개발 문서 관리, 업무실에는 단추·2줄째 없음", async () => {
  vi.mocked(isAdmin).mockResolvedValue(true);
  const stream = await renderToReadableStream(createElement(AppNav, { adminConsole: true }));
  await stream.allReady;
  const html = await new Response(stream).text();
  const at = (t: string) => html.indexOf(t);
  expect(at("견적 현황")).toBeGreaterThan(0);
  expect(at("견적 현황")).toBeLessThan(at("분석도구"));
  expect(at("분석도구")).toBeLessThan(at("SNS·블로그"));
  expect(at("SNS·블로그")).toBeLessThan(at("개발 문서 관리"));
  expect(html).toContain('id="admin-tools-subbar"');
  expect(html).not.toContain('aria-label="관리자 화면"');
  const plain = await renderNav(true);
  expect(plain).not.toContain("admin-tools-subbar");
  expect(plain).not.toContain("aria-controls=\"admin-tools-subbar\"");
});
