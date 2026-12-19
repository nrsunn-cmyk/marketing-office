"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ACCOUNTS_HREF, AUTOMATION_BLOCKS, SUBNAV_GROUPS } from "./admin-subnav";
import { activeLink, toolFor } from "./autokit/tool-links";
import { AUDIO_API_KEY_SLOT, AUDIO_SUBNAV_SLOT } from "@/features/autokit/audio/components/layout/SubnavPortal";
import ApiKeyModal from "@/features/autokit/audio/components/settings/ApiKeyModal";
import s from "./studio.module.css";

type Entry = { href: string; icon: string; label: string; base?: string };
const writing: Record<string, string> = {
  threads: "/posts/new", insta: "/posts/new", blog: "/write/ai-form",
  tistory: "/write/ai-form", wordpress: "/write", video: "/analyze",
};
const automationGroups = AUTOMATION_BLOCKS.map(({ tone, label, items }) => [
  tone,
  label,
  items.map(item => ({
    ...item, base: item.base ?? item.href,
    href: item.href + (writing[item.href.split("/").pop()!] ?? ""),
  })),
] as const);
const work = SUBNAV_GROUPS.work.items;
const groups: (readonly [tone: string, label: string, items: readonly Entry[]])[] = [
  ["start", "시작", [{ href: "/admin", icon: "⌂", label: "대시보드" }]],
  ["make", "제작", [
    { href: "/admin/studio/home", icon: "▤", label: "홈페이지 제작" },
    { href: "/admin/studio/content", icon: "✎", label: "콘텐츠 제작" },
    { href: "/admin/studio/detail", icon: "▧", label: "상세페이지 제작" },
    { href: "/admin/studio/video", icon: "▷", label: "영상 제작" },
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

function AudioGuideApiKey() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>🔑 API키등록·플랫폼연동</button>
    {open && createPortal(<ApiKeyModal isOpen onClose={() => setOpen(false)} />, document.body)}
  </>;
}

export function StudioMenu() {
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
  const audioGuide = sub === "/admin/autokit/audio/guide";
  const active = tool ? undefined
    : path === "/admin" && (query.get("view") === "accounts" || query.has("before")) || path.startsWith("/admin/accounts/") ? ACCOUNTS_HREF
    : path === "/admin" || path === "/workspace" ? "/admin"
    : path.startsWith("/tasks/") ? "/projects"
    : path.endsWith("/detail-page") ? "/admin/studio/detail"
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
      const current = el.querySelector<HTMLElement>('[aria-current="page"]');
      if (current && media.matches) el.scrollTop = Math.max(0, current.offsetTop - el.clientHeight / 2);
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [path, active]);
  const railItems = useRef<HTMLDivElement>(null);
  useEffect(() => { // 좁은 화면 가로 줄: 현재 링크가 보이게
    const el = railItems.current;
    const cur = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !cur) return;
    const media = matchMedia("(max-width: 960px)");
    const sync = () => {
      if (media.matches) el.scrollLeft = Math.max(0, cur.offsetLeft - 24);
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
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
    {/* 2안: 도구 화면에서만 둘째 칸(961px 이상 216px 옆 200px, 그 아래는 가로 줄). 도구 밖에서는 빈 칸을 두지 않는다 */}
    {tool && <nav className={s.rail} data-admin-rail="" aria-label={`${tool.label} 메뉴`}>
      {tool.showVersionInSubnav && <h2 className={s.railTitle}>
        {tool.label} <span className={s.railVersion}>{tool.version}</span>
      </h2>}
      <div ref={railItems} className={s.railItems}>
        {tool.groups.map((g, k) => <div key={k} role={g.label ? "group" : undefined} aria-label={g.label}
          className={g.separated ? s.railSeparated : undefined}>
          {g.label && <p aria-hidden="true">{g.label}</p>}
          {audioWorkspace && g.separated && <div id={AUDIO_API_KEY_SLOT} />}
          {audioGuide && g.separated && <AudioGuideApiKey />}
          {g.links.map(l => l.download
            ? <a key={l.href} href={l.href} download className={s.download}><span aria-hidden="true">{l.icon}</span>{l.label}</a>
            : <Link key={l.href} href={l.href} prefetch={false} aria-current={sub === l.href ? "page" : undefined}>
              {l.icon && <span aria-hidden="true">{l.icon}</span>}{l.label}
            </Link>)}
          {audioWorkspace && !g.separated && <div id={AUDIO_SUBNAV_SLOT} />}
        </div>)}
      </div>
    </nav>}
  </>;
}
