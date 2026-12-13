import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { isAdmin } from "@/features/admin/server";
import { AppNav } from "./app-nav";

vi.mock("@/features/admin/server", () => ({ isAdmin: vi.fn(), countAdminNewPublicInquiries: vi.fn(async () => ({ ok: false })) }));
vi.mock("@/server/auth/session", () => ({ getSessionUser: vi.fn(async () => ({ userId: "u1", email: "owner.very.long.address@nadaum.co.kr" })) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/workspace" }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));

async function renderNav(showDevelopmentDocs: boolean) {
  const stream = await renderToReadableStream(createElement(AppNav, { showDevelopmentDocs }));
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
