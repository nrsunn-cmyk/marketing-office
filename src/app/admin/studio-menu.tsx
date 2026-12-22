"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { ACCOUNTS_HREF, AUTOMATION_BLOCKS, SUBNAV_GROUPS } from "./admin-subnav";
import { activeLink, toolFor, type ToolLink } from "./autokit/tool-links";
import { AUDIO_SUBNAV_SLOT } from "@/features/autokit/audio/components/layout/SubnavPortal";
import s from "./studio.module.css";

type Entry = { href: string; icon: string; label: string; base?: string };
const entryPaths: Record<string, string> = {
  threads: "/dashboard", insta: "/dashboard", blog: "/dashboard",
  tistory: "/dashboard", wordpress: "/dashboard", video: "/analyze",
};
const automationGroups = AUTOMATION_BLOCKS.map(({ tone, label, items }) => [
  tone,
  label,
  items.map(item => ({
    ...item, base: item.base ?? item.href,
    href: item.href + (entryPaths[item.href.split("/").pop()!] ?? ""),
  })),
] as const);
const work = SUBNAV_GROUPS.work.items;
const subnavIcons: Record<string, string> = {
  "/image/analyze": "🖼️", "/image/refine": "✨", "/image/test": "🧪", "/image": "📦",
  "/insta/cardnews/plan": "💡", "/insta/cardnews/copy": "✏️", "/insta/cardnews/design": "🎨",
  "/insta/cardnews/background": "🖼️", "/insta/cardnews/export": "📤",
  "/video/vault": "📦",
};

function ToolLinkContent({ item }: { item: ToolLink }) {
  // 원본 문구에 붙어 있던 이모티콘은 장식 영역으로 옮겨 한 번만 표시한다.
  const leading = /^(\p{Extended_Pictographic}\uFE0F?)\s+/u.exec(item.label);
  const step = item.icon && /^\d+$/.test(item.icon) ? item.icon : null;
  const icon = subnavIcons[item.href.slice("/admin/autokit".length)] ?? leading?.[1]
    ?? (item.download ? "⬇️" : step ? "📌" : item.icon) ?? "📋";
  return <><span aria-hidden="true" className={s.subnavIcon}>{step ? `${icon} ${step}` : icon}</span>
    {leading ? item.label.slice(leading[0].length) : item.label}</>;
}
const groups: (readonly [tone: string, label: string, items: readonly Entry[]])[] = [
  ["start", "시작", [{ href: "/admin", icon: "⌂", label: "대시보드" }]],
  ["make", "제작", [
    { href: "/admin/studio/home", icon: "▤", label: "홈페이지 제작" },
    { href: "/admin/studio/content", icon: "✎", label: "콘텐츠 제작" },
    { href: "/admin/studio/detail", icon: "▧", label: "상세페이지 제작" },
    { href: "/admin/studio/video", icon: "▷", label: "영상 제작" },
    { href: "/admin/studio/ad", icon: "▸", label: "광고 영상 제작" },
    { href: "/admin/studio/deck", icon: "▥", label: "PPT 제작" },
    { href: "/admin/autokit/insta/cardnews", icon: "◫", label: "카드뉴스" },
    { href: "/admin/studio/brand", icon: "◇", label: "로고 및 명함 제작" },
  ]],
  ...automationGroups,
  ["work", "업무 관리", [
    ...work.filter(i => ["/admin/inquiries", "/clients", "/projects", "/quotes"].includes(i.href)),
    { href: "/admin/projects", icon: "▣", label: "신청 프로젝트" },
    { href: "/admin/works", icon: "◇", label: "공개 사례" },
  ]],
  ["keep", "보관 · 운영", [
    ...work.filter(i => ["/assets", "/results"].includes(i.href)),
    { href: "/admin/studio/execution", icon: "↗", label: "게시·성과" },
    { href: "/admin/p3", icon: "◷", label: "제작 현황" },
    { href: "/admin/p4", icon: "▦", label: "게시 현황" },
  ]],
  ["set", "설정", [...SUBNAV_GROUPS.settings.items, { href: "/admin/usage", icon: "◴", label: "AI 사용량·비용" },
    { href: "/settings", icon: "⚙", label: "내 설정" }]],
];

export function StudioMenu({ headerActions }: { headerActions?: ReactNode }) {
  const path = usePathname();
  const query = useSearchParams();
  const menu = useRef<HTMLDetailsElement>(null);
  const project = path.match(/^\/projects\/([^/]+)/)?.[1] ?? (path.startsWith("/admin/studio/") ? query.get("project") : null);
  const task = path.match(/^\/tasks\/([^/]+)/)?.[1] ?? (path.startsWith("/admin/studio/") ? query.get("task") : null);
  const params = new URLSearchParams();
  if (project) params.set("project", project);
  if (task) params.set("task", task);
  // 자동화 도구 아래에서는 그 도구의 서브 링크 하나만 현재 위치다(제작 › 카드뉴스 같은 같은 주소 바로가기는 켜지 않는다)
  const tool = toolFor(path);
  const sub = tool && activeLink(tool, path);
  const audioWorkspace = tool?.base === "/admin/autokit/audio" && sub === tool.base;
  const active = tool ? undefined
    : path === "/admin" && (query.get("view") === "accounts" || query.has("before")) || path.startsWith("/admin/accounts/") ? ACCOUNTS_HREF
    : path === "/admin" || path === "/workspace" ? "/admin"
    : path.startsWith("/tasks/") ? "/projects"
    : path.endsWith("/detail-page") ? "/admin/studio/detail"
    : path.endsWith("/ad-video") ? "/admin/studio/ad"
    : path.endsWith("/execution") ? "/admin/studio/execution"
    : groups.flatMap(([, , items]) => items).filter(({href,base = href}) =>
      path === base || (base !== "/admin" && path.startsWith(base + "/")))
      .sort((a,b) => (b.base ?? b.href).length - (a.base ?? a.href).length)[0]?.href;
  useEffect(() => {
    const el = menu.current;
    if (!el) return;
    const media = matchMedia("(min-width: 961px)");
    const sync = () => {
      el.open = media.matches;
      const current = el.querySelector<HTMLElement>('[aria-current]');
      if (current && media.matches) el.scrollTop = Math.max(0, current.offsetTop - el.clientHeight / 2);
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [path, active]);
  const subnav = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = subnav.current;
    const cur = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !cur) return;
    const sync = () => {
      const bounds = el.getBoundingClientRect();
      const link = cur.getBoundingClientRect();
      if (link.left < bounds.left + 6 || link.right > bounds.right - 6) {
        el.scrollLeft += link.left - bounds.left - 6;
      }
    };
    sync();
    const resize = new ResizeObserver(sync);
    resize.observe(el);
    return () => resize.disconnect();
  }, [path]);
  const current = (i: Entry) => tool && i.base === tool.base ? (sub ? "true" : "page") : active === i.href ? "page" : undefined;
  const closeMobileMenu = () => {
    if (menu.current && !matchMedia("(min-width: 961px)").matches) menu.current.open = false;
  };
  return <>
    <details ref={menu} className={s.menu} open>
      <summary>☰ 전체 메뉴</summary>
      <nav aria-label="전체 메뉴">
        {groups.map(([tone, label, items]) => <section key={tone} className={s[`sec-${tone}`]}>
          {tone === "start"
            ? <h2 className={s.brandTitle}><Image src="/brand/nadaum/nadaum-logo.svg" alt="나다움" width={116} height={22} unoptimized /></h2>
            : <h2>{label}</h2>}
          {items.map(i => <Link key={i.href} prefetch={false}
            href={i.href.startsWith("/admin/studio/") && params.size ? i.href + "?" + params : i.href}
            aria-current={current(i)}
            onClick={closeMobileMenu}>
            <span aria-hidden="true">{i.icon}</span>{i.label}
          </Link>)}
        </section>)}
      </nav>
    </details>
    {headerActions}
    {tool && <div className={s.subnavDivider} data-admin-subnav-divider="" aria-hidden="true" />}
    {tool && <nav ref={subnav} className={s.subnavInline} data-admin-subnav="" aria-label={`${tool.label} 메뉴`}>
      <span className={s.subnavTitle}>{tool.label}{tool.showVersionInSubnav && <> <span>{tool.version}</span></>}</span>
        {tool.groups.map((g, k) => <div key={k} role={g.label ? "group" : undefined} aria-label={g.label}
          className={g.label === "설정·안내" ? `${s.subnavGroup} ${s.subnavUtility}` : s.subnavGroup}>
          {g.links.map(l => <Fragment key={l.href}>
            {l.download
              ? <a href={l.href} download><ToolLinkContent item={l} /></a>
              : <Link href={l.href} prefetch={false} aria-current={sub === l.href ? "page" : undefined}>
                <ToolLinkContent item={l} />
              </Link>}
            {audioWorkspace && l.href === tool.base && <div className={s.audioSlot} id={AUDIO_SUBNAV_SLOT} />}
          </Fragment>)}
        </div>)}
    </nav>}
  </>;
}
