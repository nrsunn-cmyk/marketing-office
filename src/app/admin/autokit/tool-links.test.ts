import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let path = "/admin";
vi.mock("../studio.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("next/navigation", () => ({ usePathname: () => path, useSearchParams: () => new URLSearchParams() }));

const { TOOLS, toolFor, activeLink } = await import("./tool-links");
const { StudioMenu } = await import("../studio-menu");
const { default: AudioSidebar } = await import("@/features/autokit/audio/components/layout/Sidebar");

const A = "/admin/autokit";
const links = (base: string) => toolFor(base)!.groups.flatMap((g) => g.links);
const cur = (p: string) => activeLink(toolFor(p)!, p);

/** ADMIN-TOP-SUBNAV-01: 원본 링크가 상단 메뉴에 빠짐없이 유지되는지 */
describe("자동화 도구 서브 메뉴 링크", () => {
  it("8종 모두 있고 버전이 있다", () => {
    expect(TOOLS.map((t) => t.base.split("/").pop())).toEqual(["image", "audio", "video", "threads", "insta", "blog", "tistory", "wordpress"]);
    for (const t of TOOLS) expect(t.version, t.base).toMatch(/^v\d/);
  });
  it("인스타는 11개(대시보드·후보·포스팅·카드뉴스 6·설정·매뉴얼)", () => {
    expect(links(`${A}/insta`).map((l) => l.href.replace(`${A}/insta`, ""))).toEqual([
      "/dashboard", "/candidates", "/posts", "/cardnews", "/cardnews/plan", "/cardnews/copy", "/cardnews/design",
      "/cardnews/background", "/cardnews/export", "/settings", "/guide",
    ]);
  });
  it("블로그·티스토리는 확장 프로그램 받기 링크를 내려받기로 둔다", () => {
    for (const t of ["blog", "tistory"]) {
      const dl = links(`${A}/${t}`).filter((l) => l.download);
      expect(dl.map((l) => l.href)).toEqual([`${A}/${t}/api/extension-zip`]);
    }
  });
  it("모든 링크는 자기 도구 주소 아래이고 도구 안에서 겹치지 않는다", () => {
    for (const t of TOOLS) {
      const hrefs = t.groups.flatMap((g) => g.links.map((l) => l.href));
      expect(new Set(hrefs).size, t.base).toBe(hrefs.length);
      for (const h of hrefs) expect(h === t.base || h.startsWith(`${t.base}/`), h).toBe(true);
    }
  });
  it.each(TOOLS)("$label 설정 안내는 API 등록 다음에 매뉴얼을 둔다", (tool) => {
    const utility = tool.groups.find(group => group.label === "설정·안내")!.links;
    const register = utility.findIndex(link => /API|연동/.test(link.label) && !link.href.endsWith("/guide"));
    expect(register).toBeGreaterThanOrEqual(0);
    expect(utility.at(-1)?.href).toBe(`${tool.base}/guide`);
    expect(register).toBeLessThan(utility.length - 1);
  });
});

describe("현재 위치 판정", () => {
  it("정확히 일치 먼저, 그다음 가장 긴 앞부분", () => {
    expect(cur(`${A}/insta/cardnews`)).toBe(`${A}/insta/cardnews`);
    expect(cur(`${A}/insta/cardnews/plan`)).toBe(`${A}/insta/cardnews/plan`);
    expect(cur(`${A}/insta/cardnews/export`)).toBe(`${A}/insta/cardnews/export`);
    expect(cur(`${A}/insta/dashboard`)).toBe(`${A}/insta/dashboard`);
    expect(cur(`${A}/threads/posts/new`)).toBe(`${A}/threads/posts`);
    expect(cur(`${A}/image/refine`)).toBe(`${A}/image/refine`);
  });
  it("도구 첫 화면 링크(exact)는 하위 주소에서 켜지지 않는다", () => {
    expect(cur(`${A}/image`)).toBe(`${A}/image`);
    expect(cur(`${A}/image/unknown`)).toBeUndefined();
    expect(cur(`${A}/audio/guide`)).toBe(`${A}/audio/guide`);
  });
  it("도구 밖은 도구 없음, 이름이 비슷한 주소도 아님", () => {
    expect(toolFor("/admin/studio/content")).toBeUndefined();
    expect(toolFor(`${A}/imagex`)).toBeUndefined();
  });
});

describe("관리자 메뉴 화면", () => {
  const html = (p: string) => { path = p; return renderToString(createElement(StudioMenu)); };
  const automationSections = () => [...html("/admin").matchAll(/<section class="sec-(?:analysis|publish)">[\s\S]*?<\/section>/g)].map(([section]) => section);
  it.each(TOOLS)("$label 진입 시 해당 프로그램의 서브메뉴만 표시한다", (tool) => {
    const href = [...automationSections().join("").matchAll(/href="([^"]+)"/g)]
      .map((match) => match[1]).find((url) => toolFor(url) === tool);
    expect(href).toBeTruthy();
    const rail = html(href!).split("data-admin-subnav=")[1];
    expect(rail).toContain(`aria-label="${tool.label} 메뉴"`);
    expect([...rail.matchAll(/href="([^"]+)"/g)].map((match) => match[1]))
      .toEqual(tool.groups.flatMap((group) => group.links.map((link) => link.href)));
    const icons = [...rail.matchAll(/<a[^>]*><span aria-hidden="true" class="subnavIcon">([^<]+)<\/span>/g)];
    expect(icons).toHaveLength(tool.groups.flatMap(group => group.links).length);
    expect(icons.every(([, icon]) => /\p{Extended_Pictographic}/u.test(icon))).toBe(true);
  });
  const pages = (h: string) => h.match(/aria-current="page"/g)?.length ?? 0;
  it("이미지 분석은 3단계 다음에 보관함을 두고 구분선 아래에 키 등록과 매뉴얼을 둔다", () => {
    const base = `${A}/image`;
    const rail = html(base).split("data-admin-subnav=")[1];
    expect([...rail.matchAll(/href="([^"]+)"/g)].map(([, href]) => href)).toEqual([
      `${base}/analyze`, `${base}/refine`, `${base}/test`, base, `${base}/settings`, `${base}/guide`,
    ]);
    expect(rail).toMatch(/aria-current="page"[^>]*>[\s\S]*?보관함<\/a><\/div><div[^>]*class="subnavGroup subnavUtility"/);
    expect(rail.match(/class="subnavGroup subnavUtility"/g)).toHaveLength(1);
    expect(pages(rail)).toBe(1);
  });
  it("모든 도구는 제목을 표시하고 분석 프로그램 3종은 원본 버전을 함께 표시한다", () => {
    for (const name of ["image", "audio", "video"]) {
      const tool = toolFor(`${A}/${name}`)!;
      const rail = html(tool.base).replaceAll("<!-- -->", "").split("data-admin-subnav=")[1];
      expect(rail).toMatch(/^"" aria-label="[^"]+"><span class="subnavTitle">/);
      expect(rail).toContain(`${tool.label} <span>${tool.version}</span></span>`);
    }
    for (const name of ["threads", "insta", "blog", "tistory", "wordpress"]) {
      const tool = toolFor(`${A}/${name}`)!;
      expect(html(tool.base).split("data-admin-subnav=")[1]).toContain(`<span class="subnavTitle">${tool.label}</span>`);
    }
  });
  it("도구 화면: 현재 페이지 1곳(서브), 부모 도구는 true, 상단 메뉴 있음", () => {
    for (const p of [`${A}/insta/cardnews/plan`, `${A}/insta/cardnews`, `${A}/threads/dashboard`, `${A}/image/refine`, `${A}/audio`]) {
      const h = html(p);
      expect(pages(h), p).toBe(1);
      expect(h, p).toContain('aria-current="true"');
      expect(h, p).toContain("data-admin-subnav");
    }
  });
  it("도구 밖: 상단 메뉴 없음, 현재 페이지 1곳", () => {
    for (const p of ["/admin", "/admin/studio/content", "/tasks/1"]) {
      const h = html(p);
      expect(h, p).not.toContain("data-admin-subnav");
      expect(pages(h), p).toBe(1);
    }
  });
  it("음악 분석은 설정 페이지 링크를 구분선 뒤에 두고 매뉴얼을 마지막에 둔다", () => {
    const rail = html(`${A}/audio`).split("data-admin-subnav=")[1];
    expect(rail).toMatch(/id="admin-audio-subnav"[\s\S]*class="subnavGroup subnavUtility"[\s\S]*href="[^"]+\/settings"[\s\S]*href="[^"]+\/guide"/);
    const guide = html(`${A}/audio/guide`).split("data-admin-subnav=")[1];
    expect(guide).not.toContain('id="admin-audio-subnav"');
    expect(guide).toMatch(/class="subnavGroup subnavUtility"[\s\S]*href="[^"]+\/settings"[\s\S]*href="[^"]+\/guide"/);
    expect(guide).not.toContain('aria-haspopup="dialog"');
    const settings = html(`${A}/audio/settings`).split("data-admin-subnav=")[1];
    expect(settings).toMatch(/<a(?=[^>]*href="[^"]+\/settings")(?=[^>]*aria-current="page")/);
    expect(pages(settings)).toBe(1);
    expect(pages(rail)).toBe(1);
    expect(pages(guide)).toBe(1);
  });
  it("음악 보관함은 분석 모드와 설정 사이에 있고 보관함 페이지에서만 현재 위치다", () => {
    const base = `${A}/audio`;
    expect(html(base)).toMatch(/id="admin-audio-subnav"[\s\S]*\/audio\/vault[\s\S]*\/audio\/settings/);
    const vault = html(`${base}/vault`).split("data-admin-subnav=")[1];
    expect(vault).not.toContain('id="admin-audio-subnav"');
    expect(vault).toMatch(/<a(?=[^>]*href="[^"]+\/vault")(?=[^>]*aria-current="page")/);
    expect(pages(vault)).toBe(1);
  });
  it("음악 분석 상단에는 모드 버튼을 유지하고 진행 설명은 표시하지 않는다", () => {
    path = `${A}/audio`;
    const menu = renderToString(createElement(AudioSidebar, {
      variant: "subnav", selectedMode: "auto", onSelectMode: vi.fn(),
    }));
    expect(menu.match(/aria-pressed=/g)).toHaveLength(3);
    expect(menu).toContain('aria-pressed="true"');
    expect(menu).not.toContain("<ol>");
    expect(menu).not.toContain("오디오 파일 등록");
  });
  it("영상 분석은 6단계 뒤에 보관함, 구분선 뒤에 키 등록과 매뉴얼을 둔다", () => {
    const base = `${A}/video`;
    const rail = html(`${base}/vault`).split("data-admin-subnav=")[1];
    const order = [...rail.matchAll(/href="([^"]+)"/g)].map(([, href]) => href.slice(base.length));
    expect(order).toEqual(["", "/search", "/analyze", "/ideate", "/select", "/script", "/prompts", "/vault", "/settings", "/guide"]);
    expect(rail).toMatch(/aria-current="page"[^>]*\/vault"[\s\S]*class="subnavGroup subnavUtility"/);
    expect(pages(rail)).toBe(1);
  });
  it("좌측 메뉴는 두 카테고리에 도구를 지정된 순서와 진입 주소로 표시한다", () => {
    const [analysis, publish] = automationSections();
    const entries = (section: string) => [...section.matchAll(/href="([^"]+)"><span[^>]*>[^<]*<\/span>([^<]+)<\/a>/g)]
      .map(([, href, label]) => [label, href]);
    expect(analysis).toContain("<h2>분석도구</h2>");
    expect(entries(analysis)).toEqual([
      ["이미지 분석", `${A}/image/analyze`], ["음악 분석", `${A}/audio`], ["영상 분석", `${A}/video/analyze`],
    ]);
    expect(publish).toContain("<h2>SNS/블로그 자동화</h2>");
    expect(entries(publish)).toEqual([
      ["쓰레드", `${A}/threads/dashboard`], ["인스타", `${A}/insta/dashboard`], ["네이버 블로그", `${A}/blog/dashboard`],
      ["티스토리", `${A}/tistory/dashboard`], ["워드프레스", `${A}/wordpress/dashboard`],
    ]);
  });
  it("섹션 7개는 색 이름을 가진다", () => {
    const h = html("/admin");
    for (const t of ["start", "make", "analysis", "publish", "work", "keep", "set"]) expect(h).toContain(`sec-${t}`);
  });
});
