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
    expect(h).toBe('<div data-theme="dark" class="theme"><main>본문</main></div>');
    expect(readFileSync(join(root, "src/app/admin/layout.tsx"), "utf8")).not.toMatch(/features\/admin|isAdmin|supabase/);
  });

  it("notice 를 비우면 안내 상자 없이 「이 화면에서 하는 일」 문장만 한 번(/admin/works 중복 정리)", () => {
    const h = renderToString(createElement(AdminHeader, { current: "/admin/works", title: "사례 공개", lead: "설명", notice: "" }));
    expect(h.split("완료된 의뢰에서 공개 사례 초안을 만들고")).toHaveLength(2);
    expect(h).not.toMatch(/class="notice readonly/);
    expect(readFileSync(join(root, "src/app/admin/works/page.tsx"), "utf8")).toContain('notice=""');
  });

  it("관리자 머리: 나다움 로고(alt NADAUM)와 '관리자 콘솔' 배지(AGY msg_ed6cda9e89ef), 탭 8개(상담 신청·접수 설정·운영 상태 포함)·제목·기존 읽기 전용 안내", () => {
    const h = renderToString(createElement(AdminHeader, { current: "/admin/p4", title: "게시·성과 현황", lead: "설명" }));
    expect(h).toMatch(/<img[^>]*alt="NADAUM"[^>]*src="\/brand\/nadaum\/nadaum-logo\.svg"|src="\/brand\/nadaum\/nadaum-logo\.svg"[^>]*alt="NADAUM"/);
    expect(h).toContain("관리자 콘솔");
    expect(h).not.toContain("관리자 · 읽기 전용");
    expect(h).toContain('href="/admin/inquiries"');
    expect(h).toContain('aria-current="page"');
    expect((h.match(/href="\/admin/g) ?? []).length).toBe(18); // LEGAL-ADMIN-01 약관·처리방침 +1. AUTOKIT-RESTORE-01: 자동화 도구 +6. // ADMIN-BATCH1-UI-01 접수 설정·운영 상태 + DEV-DOCS-01 개발 문서 관리 + CLIENT-PROGRESS-01 신청 프로젝트
    expect(h).toContain('href="/admin/projects"');
    expect(h).toContain("운영 상태를 보기만 하는 화면입니다.");
    // ADMIN-IA-IMPL-01(주인님 확정 1안): 머리 오른쪽 개발 문서 칩 → ① 공개 상담 → ② 의뢰 진행 → 고객·설정 → 시스템 → 내부 업무실 바로가기. URL 은 그대로
    expect([...h.matchAll(/href="(\/(?:admin|workspace)[^"]*)"/g)].map((m) => m[1])).toEqual([
      "/admin/dev-docs",
      "/admin/inquiries",
      "/admin/projects",
      "/admin/works",
      "/admin/autokit/threads",
      "/admin/autokit/insta",
      "/admin/autokit/blog",
      "/admin/autokit/image",
      "/admin/autokit/audio",
      "/admin/autokit/video",
      "/admin",
      "/admin/settings",
      "/admin/legal",
      "/admin/ops",
      "/admin/audit",
      "/admin/usage",
      "/admin/p3",
      "/admin/p4",
    ]);
    // 「업무실 홈 열기」는 상단 「현황」과 같은 /workspace 라 뺐다(주인님 지시 12-10)
    expect(h).not.toContain("업무실 홈 열기");
    expect(h).toContain("② 의뢰 진행");
    expect(h).not.toContain("신청 프로젝트");
    // ③ 결과물 공개(FLOW-B-FE-01): 예정 자리 → 활성 링크, '예정' 배지 없음
    expect(h).toMatch(/<a[^>]*href="\/admin\/works"[^>]*>③ 사례 공개/);
    expect(h).not.toContain("예정");
    // 화면 맨 위 「이 화면에서 하는 일」(AGY 인계서 3절 확정 문구)
    expect(h).toContain("이 화면에서 하는 일");
    expect(h).toContain("내부 마케팅 업무실의 게시 실행 승인·대기·완료 상태와 수동 게시 기록·성과 입력 건수를 집계합니다.");
    // 활성 메뉴는 nav 안에 하나(zz-admin-a11y 와 같은 기준)
    expect(h.match(/aria-current="page"/g)?.length).toBe(1);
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
