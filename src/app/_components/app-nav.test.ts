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

it("ADMIN-TOP-NAV-PERSIST-01: 업무실 화면에서도 관리자는 관리자 콘솔 머리(홈·업무·자동화·설정, 내 설정), 일반 사용자는 업무실 머리 그대로", async () => {
  vi.mocked(isAdmin).mockResolvedValue(false);
  const normal = await renderNav();
  expect(normal).not.toContain("data-admin-console");
  expect(normal).not.toContain("admin-tools-subbar");
  expect(normal).toContain("견적 현황");
  expect(normal).toMatch(/href="\/settings"[^>]*>설정<\/a>/);
  expect(normal).not.toContain('href="/admin/dev-docs"');

  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav();
  expect(html).toMatch(/<div data-theme="dark" data-admin-console="" class="[^"]*" style="display:contents"><header/);
  expect(html).toContain(">홈</a>");
  expect(html).toContain(">자동화</button>");
  expect(html).toContain('id="admin-tools-subbar"');
  expect(html).not.toContain("견적 현황");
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
  expect(html.indexOf("<strong>관리자</strong>")).toBeLessThan(html.indexOf('href="/settings"'));
});

it("관리자 머리글용 나다움 로고와 배지는 관리자 홈에 연결한다", async () => {
  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav();
  expect(html).toMatch(/href="\/admin"[^>]*>.*?nadaum-logo\.svg.*?관리자 콘솔<\/span><\/a>/);
  expect(html).toContain("마케팅 업무실");
});

it("업무실 메뉴는 지금 화면 하나만 현재 위치로 표시한다", async () => {
  const project = await renderLinks("/projects/123");
  expect(project).toMatch(/<a(?=[^>]*href="\/projects")(?=[^>]*aria-current="page")[^>]*>/);
  expect(project.match(/aria-current="page"/g)).toHaveLength(1);
  expect(await renderLinks("/admin/projects")).not.toContain('aria-current="page"');
});

it("ADMIN-TOP-NAV-V2-01: 관리자 콘솔 1줄째는 홈 → 업무 → 자동화 → 설정(업무실 6메뉴·개발 문서 관리·분석도구 없음), 업무실에는 단추·2줄째 없음", async () => {
  vi.mocked(isAdmin).mockResolvedValue(true);
  const stream = await renderToReadableStream(createElement(AppNav, { adminConsole: true }));
  await stream.allReady;
  const html = await new Response(stream).text();
  const menu = html.slice(html.indexOf('aria-label="주 메뉴"'), html.indexOf('id="admin-tools-subbar"'));
  const at = (t: string) => menu.indexOf(t);
  expect(at(">홈</a>")).toBeGreaterThan(0);
  expect(at(">홈</a>")).toBeLessThan(at(">업무</button>"));
  expect(at(">업무</button>")).toBeLessThan(at(">자동화</button>"));
  expect(at(">자동화</button>")).toBeLessThan(at(">설정</button>"));
  for (const gone of ["견적 현황", "분석도구", "개발 문서 관리", 'href="/workspace"', "대시보드"]) expect(menu).not.toContain(gone);
  expect(html).toContain('id="admin-tools-subbar"');
  vi.mocked(isAdmin).mockResolvedValue(false);
  const plain = await renderNav();
  expect(plain).not.toContain("admin-tools-subbar");
  expect(plain).toContain("견적 현황");
});
