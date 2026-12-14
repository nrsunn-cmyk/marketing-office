import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin", useSearchParams: () => new URLSearchParams() }));

const { AdminSubnav, AdminTopMenu, AdminSubnavProvider, isSubnavCurrent, SUBNAV_GROUPS, subnavGroupOf } = await import("./admin-subnav");

/** ADMIN-TOP-NAV-V2-01 주소 → 2줄째 묶음, 1줄째 「홈 | 업무 | 자동화 | 설정」 */
describe("관리자 상단 4메뉴와 2줄째 서브 바", () => {
  it("주소마다 기본 묶음: 홈은 없음, 업무·자동화·설정은 인계서 경로대로", () => {
    expect(subnavGroupOf("/admin")).toBeNull();
    expect(subnavGroupOf("/admin", true)).toBe("settings");
    for (const p of ["/admin/inquiries", "/admin/inquiries/1", "/admin/projects", "/admin/works/2", "/clients/3", "/projects", "/tasks/4", "/assets", "/results", "/quotes/5", "/admin/p3", "/admin/p4"]) expect(subnavGroupOf(p), p).toBe("work");
    for (const p of ["/admin/autokit/image", "/admin/autokit/audio", "/admin/autokit/video/new", "/admin/autokit/threads/dashboard", "/admin/autokit/insta", "/admin/autokit/blog", "/admin/autokit/tistory/posts"]) expect(subnavGroupOf(p), p).toBe("automation");
    for (const p of ["/admin/settings", "/admin/legal", "/admin/ops", "/admin/audit", "/admin/accounts/1", "/admin/dev-docs/x"]) expect(subnavGroupOf(p), p).toBe("settings");
    for (const p of ["/admin/usage", "/workspace", "/admin/settingsx", null]) expect(subnavGroupOf(p), String(p)).toBeNull();
  });

  it("현재 화면 판정: 업무실 계정만 쿼리를 본다, 하위 주소 포함", () => {
    expect(isSubnavCurrent("/admin?view=accounts", "/admin", true)).toBe(true);
    expect(isSubnavCurrent("/admin?view=accounts", "/admin", false)).toBe(false);
    expect(isSubnavCurrent("/admin/ops", "/admin/ops", false)).toBe(true);
    expect(isSubnavCurrent("/admin/ops", null, false)).toBe(false);
    expect(isSubnavCurrent("/admin/autokit/threads", "/admin/autokit/threads/dashboard", false)).toBe(true);
    expect(isSubnavCurrent("/admin/autokit/blog", "/admin/autokit/blogger", false)).toBe(false);
    expect(isSubnavCurrent("/projects", "/tasks/9", false)).toBe(true);
  });

  it("이미지 분석은 분석 화면으로 열고, 보관함·분석·하위 화면 모두에서 켜진다(주인님 12-15 지시)", () => {
    const image = SUBNAV_GROUPS.automation.items[0];
    expect(image.href).toBe("/admin/autokit/image/analyze");
    for (const p of ["/admin/autokit/image", "/admin/autokit/image/analyze", "/admin/autokit/image/refine"]) {
      const html = renderToString(createElement(AdminSubnav, { pathname: p, accounts: false }));
      expect(html, p).toMatch(/<a(?=[^>]*href="\/admin\/autokit\/image\/analyze")(?=[^>]*aria-current="page")[^>]*>/);
      expect(html.match(/aria-current="page"/g), p).toHaveLength(1);
    }
  });

  it("항목 순서·이름은 인계서 그대로, AI 사용량·비용은 없다(주소는 유지)", () => {
    const names = (g: keyof typeof SUBNAV_GROUPS) => SUBNAV_GROUPS[g].items.map((i) => `${i.icon} ${i.label}`);
    expect(names("work")).toEqual(["📩 상담 신청", "🏢 고객", "📁 프로젝트", "🗂️ 자료실", "✨ 결과물", "🧾 견적 현황", "🎬 콘텐츠 제작", "📈 게시·성과"]);
    expect(names("automation")).toEqual(["🖼️ 이미지 분석", "🎵 음악 분석", "🎥 영상 분석", "🧵 쓰레드", "📸 인스타", "✍️ 네이버 블로그", "🟠 티스토리", "🔵 워드프레스"]);
    expect(SUBNAV_GROUPS.automation.items.filter((i) => i.soon).map((i) => i.label)).toEqual([]); // AUTOKIT-TISTORY-01·WP-01: 티스토리·워드프레스 열림
    expect(names("settings")).toEqual(["🔑 업무실 계정", "🏢 접수·사업자 설정", "📜 약관·처리방침", "🩺 운영 상태", "🧾 활동 기록", "📚 개발 문서"]);
    const all = Object.values(SUBNAV_GROUPS).flatMap((g) => g.items.map((i) => i.href + i.label));
    expect(all.join()).not.toMatch(/usage|AI 사용량/);
  });

  it("ADMIN-SUBNAV-3D-BLOCK-01: 자동화 2줄째는 「분석도구」(시안 통) | 「SNS/블로그」(마젠타 통) 두 블럭, 업무·설정은 블럭 없음", () => {
    const html = renderToString(createElement(AdminSubnav, { pathname: "/admin/autokit/audio", accounts: false }));
    const groups = [...html.matchAll(/<div role="group" aria-label="([^"]+)"[^>]*>.*?<\/ul><\/div>/g)];
    expect(groups.map((g) => g[1])).toEqual(["분석도구", "SNS/블로그"]);
    expect(groups[0][0]).toMatch(/class="tabs segment segmentAnalysis"/);
    expect([...groups[0][0].matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/admin/autokit/image/analyze", "/admin/autokit/audio", "/admin/autokit/video"]);
    expect(groups[1][0]).toMatch(/class="tabs segment segmentPublish"/);
    expect(groups[1][0]).toContain("네이버 블로그");
    expect(groups[1][0].match(/aria-disabled="true"/g)).toBeNull(); // 티스토리·워드프레스 열림: 준비 중 탭 없음
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(renderToString(createElement(AdminSubnav, { pathname: "/admin/ops", accounts: false }))).not.toContain('role="group"');
  });

  it("1줄째는 홈 링크 + 단추 3개(aria-expanded·aria-controls), 지금 화면의 묶음만 열림", () => {
    const render = (pathname: string, accounts = false) => renderToString(createElement(AdminSubnavProvider, null, createElement(AdminTopMenu, { pathname, accounts })));
    const insta = render("/admin/autokit/insta");
    expect(insta.match(/<button[^>]*type="button"[^>]*>/g)).toHaveLength(3);
    expect(insta.match(/aria-controls="admin-tools-subbar"/g)).toHaveLength(3);
    expect(insta).toMatch(/<button(?=[^>]*aria-expanded="true")[^>]*>.*?자동화<\/button>/);
    expect(insta.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(insta.indexOf("홈")).toBeLessThan(insta.indexOf("업무"));
    expect(insta.indexOf("업무")).toBeLessThan(insta.indexOf("자동화"));
    expect(insta.indexOf("자동화")).toBeLessThan(insta.indexOf("설정"));
    const home = render("/admin");
    expect(home).toMatch(/<a(?=[^>]*href="\/admin")(?=[^>]*aria-current="page")[^>]*>.*?홈<\/a>/);
    expect(home.match(/aria-expanded="false"/g)).toHaveLength(3);
    const accounts = render("/admin", true);
    expect(accounts).not.toContain('aria-current="page"');
    expect(accounts).toMatch(/<button(?=[^>]*aria-expanded="true")[^>]*>.*?설정<\/button>/);
  });
});
