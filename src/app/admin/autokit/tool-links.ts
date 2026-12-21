// ADMIN-LEFTNAV-SECTIONS-01(2안): 자동화 도구 8종의 기존 왼쪽 메뉴를 관리자 좌측 메뉴의 둘째 칸(서브)으로 올린다.
// 링크의 주소·문구는 각 원본 Sidebar의 상수를 다시 쓴다. 현재 위치 판정은 순수 함수로 둔다.
import * as image from "@/features/autokit/image/components/layout/Sidebar";
import * as video from "@/features/autokit/video/components/layout/Sidebar";
import * as threads from "@/features/autokit/threads/components/layout/Sidebar";
import * as insta from "@/features/autokit/insta/components/layout/Sidebar";
import * as blog from "@/features/autokit/blog/components/layout/BlogSidebar";
import * as tistory from "@/features/autokit/tistory/components/layout/TistorySidebar";
import * as wordpress from "@/features/autokit/wordpress/components/layout/Sidebar";
import { APP_VERSION as AUDIO_VERSION } from "@/features/autokit/audio/components/layout/Sidebar";
import { APP_VERSION as BLOG_VERSION } from "@/features/autokit/blog/utils/version";
import { APP_VERSION as TISTORY_VERSION } from "@/features/autokit/tistory/utils/version";
import { APP_VERSION as WORDPRESS_VERSION } from "@/features/autokit/wordpress/lib/version";

export type ToolLink = {
  href: string;
  label: string;
  /** 꾸밈(화면 읽기 이름에는 넣지 않는다) */
  icon?: string;
  /** 이 주소와 똑같을 때만 현재 위치(도구 첫 화면·카드뉴스 홈) */
  exact?: boolean;
  /** 파일 내려받기(현재 위치 후보가 아니다) */
  download?: boolean;
};
export type ToolGroup = { label?: string; separated?: true; links: ToolLink[] };
export type Tool = { base: string; label: string; version: string; showVersionInSubnav?: true; groups: ToolGroup[] };

type Raw = { href: string; label: string; icon?: unknown; step?: number; exact?: boolean };
const link = ({ href, label, icon, step, exact }: Raw, opts: Partial<ToolLink> = {}): ToolLink => ({
  href, label, exact, icon: typeof icon === "string" ? icon : step !== undefined ? String(step) : undefined, ...opts,
});
const all = (items: readonly Raw[]) => items.map((i) => link(i));
const FLOW = "작업 순서";
const UTIL = "설정·안내";

const A = "/admin/autokit";
const videoVaultUrl = `${A}/video/vault`;
const videoUtilityLinks = video.UTILITY_ITEMS.map((item) => link({ ...item, icon: undefined }));
export const TOOLS: Tool[] = [
  { base: `${A}/image`, label: "이미지 분석", version: image.APP_VERSION, showVersionInSubnav: true, groups: [
    { label: FLOW, links: [...all(image.FLOW_STEPS), link(image.OVERVIEW_ITEM, { exact: true })] },
    { label: UTIL, separated: true, links: all([...image.UTILITY_ITEMS].sort((a, b) => Number(a.isGuide) - Number(b.isGuide))) },
  ] },
  // 음악 분석의 모드와 API 키 단추는 분석 화면에서 해당 메뉴 묶음으로 옮겨 그린다.
  { base: `${A}/audio`, label: "음악 분석", version: AUDIO_VERSION, showVersionInSubnav: true, groups: [
    { label: FLOW, links: [
      { href: `${A}/audio`, label: "분석 화면", icon: "🎚️", exact: true },
      { href: `${A}/audio/vault`, label: "보관함", icon: "📦" },
    ] },
    { label: UTIL, separated: true, links: [{ href: `${A}/audio/settings`, label: "API키등록·플랫폼연동", icon: "🔑" }, { href: `${A}/audio/guide`, label: "📖 연동 & 사용 매뉴얼" }] },
  ] },
  { base: `${A}/video`, label: "영상 분석", version: video.APP_VERSION, showVersionInSubnav: true, groups: [
    { links: [link(video.OVERVIEW_ITEM, { exact: true })] },
    { label: FLOW, links: [...all(video.FLOW_STEPS), ...videoUtilityLinks.filter((item) => item.href === videoVaultUrl)] },
    { label: UTIL, separated: true, links: videoUtilityLinks.filter((item) => item.href !== videoVaultUrl) },
  ] },
  { base: `${A}/threads`, label: "쓰레드", version: threads.APP_VERSION, groups: [
    { links: [link(threads.OVERVIEW_ITEM)] },
    { label: FLOW, links: all(threads.FLOW_STEPS) },
    { label: UTIL, links: all(threads.UTILITY_ITEMS) },
  ] },
  { base: `${A}/insta`, label: "인스타", version: insta.APP_VERSION, groups: [
    { links: [link(insta.OVERVIEW_ITEM)] },
    { label: FLOW, links: all(insta.FLOW_STEPS) },
    { label: "카드뉴스", links: all(insta.CARDNEWS_ITEMS) },
    { label: UTIL, links: all(insta.UTILITY_ITEMS) },
  ] },
  { base: `${A}/blog`, label: "네이버 블로그", version: BLOG_VERSION, groups: [
    { links: [link(blog.OVERVIEW_ITEM)] },
    { label: FLOW, links: all(blog.FLOW_STEPS) },
    { label: UTIL, links: [
      ...(blog.EXTENSION_ENABLED ? [{ href: `${A}/blog/api/extension-zip`, label: `확장 프로그램 받기 (${BLOG_VERSION})`, icon: "⬇", download: true }] : []),
      ...all(blog.UTILITY_ITEMS),
    ] },
  ] },
  { base: `${A}/tistory`, label: "티스토리", version: TISTORY_VERSION, groups: [
    { links: [link(tistory.OVERVIEW_ITEM)] },
    { label: FLOW, links: all(tistory.FLOW_STEPS) },
    { label: UTIL, links: [
      { href: `${A}/tistory/api/extension-zip`, label: `확장 프로그램 받기 (${TISTORY_VERSION})`, icon: "⬇", download: true },
      ...all(tistory.UTILITY_ITEMS),
    ] },
  ] },
  { base: `${A}/wordpress`, label: "워드프레스", version: WORDPRESS_VERSION, groups: [
    { links: [link(wordpress.OVERVIEW_ITEM)] },
    { label: FLOW, links: all(wordpress.FLOW_STEPS) },
    { label: UTIL, links: all(wordpress.UTILITY_ITEMS) },
  ] },
];

const under = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** 주소가 속한 도구(없으면 undefined) */
export function toolFor(path: string): Tool | undefined {
  return TOOLS.find((t) => under(path, t.base));
}

/** 도구 안 현재 링크: 똑같은 주소 먼저, 그다음 가장 긴 앞부분 일치(exact·내려받기 링크는 앞부분 일치 제외) */
export function activeLink(tool: Tool, path: string): string | undefined {
  return tool.groups.flatMap((g) => g.links)
    .filter((l) => !l.download && (path === l.href || (!l.exact && path.startsWith(`${l.href}/`))))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}
