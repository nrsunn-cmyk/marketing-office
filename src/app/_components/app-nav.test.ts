import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { isAdmin } from "@/features/admin/server";
import { AppNav } from "./app-nav";
import { NavLinks } from "./nav-links";

vi.mock("@/features/admin/server", () => ({ isAdmin: vi.fn(), countAdminNewPublicInquiries: vi.fn(async () => ({ ok: false })) }));
vi.mock("@/server/auth/session", () => ({ getSessionUser: vi.fn(async () => ({ userId: "u1", email: "owner.very.long.address@nadaum.co.kr" })) }));
let path = "/workspace";
vi.mock("next/navigation", () => ({ usePathname: () => path, useSearchParams: () => new URLSearchParams() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));

async function renderNav() {
  const stream = await renderToReadableStream(createElement(AppNav));
  await stream.allReady;
  return new Response(stream).text();
}

async function renderLinks(pathname: string) {
  const stream = await renderToReadableStream(createElement(NavLinks, { pathname }));
  await stream.allReady;
  return new Response(stream).text();
}

it("ADMIN-TOP-NAV-PERSIST-01: 업무실 화면에서도 관리자는 전체 메뉴와 내 설정, 일반 사용자는 업무실 머리 그대로", async () => {
  vi.mocked(isAdmin).mockResolvedValue(false);
  const normal = await renderNav();
  expect(normal).not.toContain("data-admin-console");
  expect(normal).not.toContain("admin-tools-subbar");
  expect(normal).toContain("견적 현황");
  expect(normal).toMatch(/href="\/settings"[^>]*>설정<\/a>/);
  expect(normal).not.toContain('href="/admin/dev-docs"');

  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav();
  expect(html).toMatch(/<div data-admin-console="" class="[^"]*" style="display:contents"><header/);
  expect(html).toContain('aria-label="전체 메뉴"');
  expect(html).toContain('href="/admin/studio/home"');
  expect(html).toContain("견적 현황");
  expect(html).toContain("홈페이지 제작");
  expect(html).not.toContain('id="admin-tools-subbar"');
  expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  expect(html).toMatch(/href="\/settings"[^>]*>내 설정<\/a>/);
});

it("ADMIN-NAV-IDENTITY-01: 관리자에게만 「설정」 왼쪽에 「관리자 / 이메일」, 전체 이메일은 글자와 title 에 남긴다", async () => {
  vi.mocked(isAdmin).mockResolvedValue(false);
  const normal = await renderNav();
  expect(normal).not.toContain("관리자</strong>");
  expect(normal).not.toContain("owner.very.long.address@nadaum.co.kr");

  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav();
  expect(html).toContain("<strong>관리자</strong>");
  expect(html).toContain(">owner.very.long.address@nadaum.co.kr</span>");
  expect(html).toContain('title="관리자 owner.very.long.address@nadaum.co.kr"');
  expect(html).toContain("text-overflow:ellipsis");
  // 「설정」 링크보다 앞(왼쪽)
  expect(html.indexOf("<strong>관리자</strong>")).toBeLessThan(html.lastIndexOf('href="/settings"'));
});

it("관리자 로고는 좌측 첫 카테고리의 제목 칸을 채우고 대시보드 링크는 아래에 둔다", async () => {
  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav();
  expect(html.match(/src="\/brand\/nadaum\/nadaum-logo\.svg"/g)).toHaveLength(1);
  const firstSection = html.match(/<nav aria-label="전체 메뉴">(<section[^>]*>[\s\S]*?<\/section>)/)?.[1];
  expect(firstSection).toMatch(/<h2[^>]*><img(?=[^>]*alt="나다움")[^>]*src="\/brand\/nadaum\/nadaum-logo\.svg"[^>]*\/><\/h2><a[^>]*href="\/admin"[^>]*>.*대시보드<\/a>/);
  expect(html).not.toContain("관리자 콘솔");
  expect(html).not.toContain('href="/workspace"');
});

it("업무실 메뉴는 지금 화면 하나만 현재 위치로 표시한다", async () => {
  const project = await renderLinks("/projects/123");
  expect(project).toMatch(/<a(?=[^>]*href="\/projects")(?=[^>]*aria-current="page")[^>]*>/);
  expect(project.match(/aria-current="page"/g)).toHaveLength(1);
  expect(await renderLinks("/admin/projects")).not.toContain('aria-current="page"');
});

it("관리자는 하나의 전체 메뉴로 제작과 기존 관리 경로에 접근한다", async () => {
  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav();
  expect(html.match(/aria-label="전체 메뉴"/g)).toHaveLength(1);
  for (const href of ["/admin/studio/home", "/admin/studio/content", "/admin/studio/execution", "/admin/autokit/insta/posts/new", "/admin/dev-docs", "/admin?view=accounts", "/admin/p3", "/admin/p4"]) {
    expect(html).toContain(`href="${href}"`);
  }
  vi.mocked(isAdmin).mockResolvedValue(false);
  const plain = await renderNav();
  expect(plain).not.toContain("admin-tools-subbar");
  expect(plain).toContain("견적 현황");
});

it("도구 화면의 관리자 동작이 상단 도구 메뉴보다 앞에 한 번만 표시된다", async () => {
  vi.mocked(isAdmin).mockResolvedValue(true);
  path = "/admin/autokit/blog/guide";
  try {
    const html = await renderNav();
    expect(html.match(/action="\/auth\/signout"/g)).toHaveLength(1);
    expect(html).toMatch(/action="\/auth\/signout"[\s\S]*data-admin-subnav-divider="" aria-hidden="true"[\s\S]*data-admin-subnav="" aria-label="네이버 블로그 메뉴"/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  } finally {
    path = "/workspace";
  }
});
