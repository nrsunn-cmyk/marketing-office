import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/** NADAUM-BRAND-ADMIN-THEME-01 관리자 화면 나다움 테마: 레이아웃·로고·파비콘·토큰 대비 */
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => true, countAdminNewPublicInquiries: async () => ({ ok: false, code: "ERROR", message: "x" }), countAdminPublicInquiries: async () => ({ ok: false, code: "ERROR", message: "x" }) }));
vi.mock("./admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { default: AdminLayout } = await import("./layout");
const { AdminHeader } = await import("./admin-parts");
const { AdminSubnav } = await import("./admin-subnav");

const root = process.cwd();
const css = readFileSync(join(root, "src/app/admin/admin.module.css"), "utf8");
const themeBlock = css.match(/\.theme\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
const token = (name: string) => themeBlock.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe("관리자 나다움 테마", () => {
  it("레이아웃은 관리자 화면만 data-theme=dark + theme 로 감싼다(서버 조회 없음)", () => {
    const h = renderToString(createElement(AdminLayout, null, createElement("main", null, "본문")));
    expect(h).toBe('<div data-theme="dark" data-admin-console="" class="theme"><main>본문</main></div>');
    expect(readFileSync(join(root, "src/app/admin/layout.tsx"), "utf8")).not.toMatch(/features\/admin|isAdmin|supabase/);
  });

  it("AUTOKIT-SHELL-HEADER-REMOVE-01: 관리자 머리말은 화면 읽기용 제목만(큰 제목·설명 상자·? 기능 안내 없음), 되돌릴 수 없는 일의 경고만 보인다", () => {
    const h = renderToString(createElement(AdminHeader, { current: "/admin/legal", title: "약관·처리방침", lead: "설명", notice: "안내" }));
    expect(h).toBe('<h1 class="srOnly">약관·처리방침</h1>');
    const warn = renderToString(createElement(AdminHeader, { current: "/admin", title: "계정 상세", lead: "설명", notice: "영구 삭제는 되돌릴 수 없습니다.", noticeTone: "warn" }));
    expect(warn).toBe('<h1 class="srOnly">계정 상세</h1><p class="warnNotice" role="note">영구 삭제는 되돌릴 수 없습니다.</p>');
  });

  it("ADMIN-TOP-NAV-V2-01: 설정 화면 2줄째는 설정 6개(AI 사용량 제외), 현재 화면 1개, 본문 위 탭 줄 없음", () => {
    const html = renderToString(createElement(AdminSubnav, { pathname: "/admin/legal", accounts: false }));
    expect(html).toContain('aria-label="설정 메뉴"');
    expect([...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1])).toEqual([
      "/admin?view=accounts", "/admin/settings", "/admin/legal", "/admin/ops", "/admin/audit", "/admin/dev-docs",
    ]);
    expect(html).not.toContain("AI 사용량");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/<a(?=[^>]*href="\/admin\/legal")(?=[^>]*aria-current="page")[^>]*>/);
  });

  it("업무실 계정은 /admin?view=accounts 또는 넘김(before)일 때만 현재 화면", () => {
    const on = renderToString(createElement(AdminSubnav, { pathname: "/admin", accounts: true }));
    expect(on).toMatch(/<a(?=[^>]*href="\/admin\?view=accounts")(?=[^>]*aria-current="page")[^>]*>/);
    expect(renderToString(createElement(AdminSubnav, { pathname: "/admin", accounts: false }))).not.toContain('aria-current="page"');
  });

  it("관리자 화면은 모두 최신 2줄 관리자 머리(AppNav adminConsole)를 쓴다(LEGAL-ADMIN-INTEG-01 F1)", async () => {
    const { readdirSync } = await import("node:fs");
    const pages = (readdirSync(join(root, "src/app/admin"), { recursive: true }) as string[]).filter((f) => /(^|[\\/])page\.tsx$/.test(f));
    const plain = pages.filter((f) => /<AppNav(?![^>]*adminConsole)[^>]*\/>/.test(readFileSync(join(root, "src/app/admin", f), "utf8")));
    expect(pages.length).toBeGreaterThan(10);
    expect(plain).toEqual([]);
  });

  it("업무·자동화 화면은 그 묶음만 2줄째에, 홈·그 밖은 2줄째 없음", () => {
    const image = renderToString(createElement(AdminSubnav, { pathname: "/admin/autokit/image", accounts: false }));
    expect(image).toContain('aria-label="자동화 메뉴"');
    expect([...image.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/admin/autokit/image/analyze", "/admin/autokit/audio", "/admin/autokit/video", "/admin/autokit/threads", "/admin/autokit/insta", "/admin/autokit/blog", "/admin/autokit/tistory", "/admin/autokit/wordpress"]);
    expect(image.match(/aria-current="page"/g)).toHaveLength(1);
    expect(image.match(/aria-disabled="true"/g)).toBeNull(); // 티스토리·워드프레스 열림: 준비 중 탭 없음
    expect(image).toContain("티스토리");
    expect(image).toContain("워드프레스");
    const work = renderToString(createElement(AdminSubnav, { pathname: "/admin/p4", accounts: false }));
    expect(work).toContain('aria-label="업무 메뉴"');
    expect([...work.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/admin/inquiries", "/clients", "/projects", "/assets", "/results", "/quotes", "/admin/p3", "/admin/p4"]);
    expect(work).toMatch(/<a(?=[^>]*href="\/admin\/p4")(?=[^>]*aria-current="page")[^>]*>/);
    for (const p of ["/admin", "/admin/usage", "/workspace", null]) {
      const h = renderToString(createElement(AdminSubnav, { pathname: p, accounts: false }));
      expect(h).toMatch(/<nav[^>]*id="admin-tools-subbar"[^>]*hidden=""/);
      expect(h).not.toContain("<a");
    }
  });

  it("관리자 파비콘은 /admin 폴더에만(나다움 파비콘), 루트 파비콘은 그대로", () => {
    const fav = readFileSync(join(root, "public/brand/nadaum/nadaum-favicon.svg"), "utf8");
    expect(readFileSync(join(root, "src/app/admin/icon.svg"), "utf8")).toBe(fav);
    expect(readFileSync(join(root, "src/app/icon.svg"), "utf8")).not.toBe(fav);
    expect(existsSync(join(root, "public/brand/nadaum/nadaum-logo.svg"))).toBe(true);
  });

  it("토큰 대비(WCAG AA 4.5:1 이상): 본문·보조·링크·기본 단추 글자(ADMIN-CINEMA-V3-01 v3 1안 값)", () => {
    const [bg, surface, subtle, text, muted, primary, primaryHover, onPrimary] = ["bg-app", "bg-surface", "bg-subtle", "text-main", "text-muted", "primary-600", "primary-700", "text-on-primary"].map(token);
    for (const v of [bg, surface, subtle, text, muted, primary, primaryHover, onPrimary]) expect(v).toMatch(/^#[0-9a-f]{6}$/i);
    expect([bg, surface, subtle].map((v) => v!.toLowerCase())).toEqual(["#07050e", "#120e1e", "#19132a"]);
    expect(primary!.toLowerCase()).toBe("#e879f9"); // 링크·강조 글자(공개 홈 v3 와 같음)
    expect(onPrimary!.toLowerCase()).toBe("#07050e"); // 분홍보라 바탕 위 흰 글자 금지(대비 부족)
    const pairs: [string, string, string][] = [
      ["본문/배경", text!, bg!],
      ["본문/카드", text!, surface!],
      ["보조/카드", muted!, surface!],
      ["보조/옅은 면", muted!, subtle!],
      ["링크/카드", primary!, surface!],
      ["링크/배경", primary!, bg!],
      ["링크/옅은 면", primary!, subtle!],
      ["단추 글자/분홍보라", onPrimary!, primary!],
      ["단추 글자/분홍보라 hover", onPrimary!, primaryHover!],
    ];
    for (const [name, a, b] of pairs) expect(contrast(a, b), `${name} ${a}/${b}`).toBeGreaterThanOrEqual(4.5);
  });

  it("주 단추·콘솔 활성 탭: 흰 글자 + #9333EA→#C026D3(양 끝 모두 4.5:1 이상), 필터 칩 활성은 흰 바탕·짙은 글자", () => {
    expect(css).toContain("--accent-gradient: linear-gradient(135deg, #9333ea 0%, #c026d3 100%);");
    for (const stop of ["#9333ea", "#c026d3"]) expect(contrast("#ffffff", stop), stop).toBeGreaterThanOrEqual(4.5);
    // 콘솔 9탭 활성(퍼플) / 그 밖 칩 활성(흰 바탕)
    expect(css).toMatch(/\.console \.tabActive,\n\.console \.tabActive:hover \{[^}]*background-image: var\(--accent-gradient\);[^}]*color: #ffffff;/);
    expect(css).toMatch(/\n\.tabActive,\n\.tabActive:hover \{\n  border-color: #ffffff;\n  background: #ffffff;\n  color: #07050e;/);
    expect(contrast("#07050e", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    // 공용 주 단추(.button)는 관리자 안에서만 그라데이션 + 흰 글자
    expect(css).toMatch(/:root \.theme\.theme button\[class\*="button"\],\n:root \.theme\.theme a\[class\*="button"\] \{[^}]*background-color: #9333ea;[^}]*color: #ffffff !important;/);
    // 움직임 줄이기 블록이 맨 끝
    expect(css.trimEnd().endsWith("}\n}")).toBe(true);
    expect(css.lastIndexOf("@media (prefers-reduced-motion: reduce)")).toBeGreaterThan(css.lastIndexOf(".exportBox"));
  });
});

// 화면 점검용 HTML(환경 변수로만). Plan/…/NADAUM-BRAND-ADMIN-THEME-01/admin-browser.mjs 가 쓴다
if (process.env.ADMIN_THEME_HARNESS) {
  const out = process.env.ADMIN_THEME_HARNESS;
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "header.html"), renderToString(createElement(AdminHeader, { current: "/admin", title: "업무실 계정", lead: "설명" })));
}
