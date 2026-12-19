"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { SUBNAV_GROUPS, ACCOUNTS_HREF } from "./admin-subnav";
import s from "./studio.module.css";

type Entry = { href: string; icon: string; label: string; base?: string };
const writing: Record<string, string> = {
  threads: "/posts/new", insta: "/posts/new", blog: "/write/ai-form",
  tistory: "/write/ai-form", wordpress: "/write", video: "/analyze",
};
const tools = SUBNAV_GROUPS.automation.items.map(item => ({
  ...item, base: item.base ?? item.href,
  href: item.href + (writing[item.href.split("/").pop()!] ?? ""),
}));
const work = SUBNAV_GROUPS.work.items;
const groups: [string, Entry[]][] = [
  ["시작", [{ href: "/admin", icon: "⌂", label: "대시보드" }]],
  ["제작", [
    { href: "/admin/studio/home", icon: "▤", label: "홈페이지 제작" },
    { href: "/admin/studio/content", icon: "✎", label: "콘텐츠 제작" },
    { href: "/admin/studio/detail", icon: "▧", label: "상세페이지 제작" },
    { href: "/admin/studio/video", icon: "▷", label: "영상 제작" },
    { href: "/admin/studio/ad", icon: "▸", label: "광고 영상 제작" },
    { href: "/admin/studio/deck", icon: "▥", label: "PPT 제작" },
    { href: "/admin/autokit/insta/cardnews", icon: "◫", label: "카드뉴스" },
    { href: "/admin/studio/brand", icon: "◇", label: "로고 및 명함 제작" },
  ]],
  ["자동화 · 분석 및 SNS", tools],
  ["업무 관리", [
    ...work.filter(i => ["/admin/inquiries", "/clients", "/projects", "/quotes"].includes(i.href)),
    { href: "/admin/projects", icon: "▣", label: "신청 프로젝트" },
    { href: "/admin/works", icon: "◇", label: "공개 사례" },
  ]],
  ["보관 · 운영", [
    ...work.filter(i => ["/assets", "/results"].includes(i.href)),
    { href: "/admin/studio/execution", icon: "↗", label: "게시·성과" },
    { href: "/admin/p3", icon: "◷", label: "제작 현황" },
    { href: "/admin/p4", icon: "▦", label: "게시 현황" },
  ]],
  ["설정", [...SUBNAV_GROUPS.settings.items, { href: "/admin/usage", icon: "◴", label: "AI 사용량·비용" },
    { href: "/settings", icon: "⚙", label: "내 설정" }]],
];

export function StudioMenu() {
  const path = usePathname();
  const query = useSearchParams();
  const menu = useRef<HTMLDetailsElement>(null);
  const project = path.match(/^\/projects\/([^/]+)/)?.[1] ?? (path.startsWith("/admin/studio/") ? query.get("project") : null);
  const task = path.match(/^\/tasks\/([^/]+)/)?.[1] ?? (path.startsWith("/admin/studio/") ? query.get("task") : null);
  const params = new URLSearchParams();
  if (project) params.set("project", project);
  if (task) params.set("task", task);
  const active = path === "/admin" && (query.get("view") === "accounts" || query.has("before")) || path.startsWith("/admin/accounts/") ? ACCOUNTS_HREF
    : path === "/admin" || path === "/workspace" ? "/admin"
    : path.startsWith("/tasks/") ? "/projects"
    : path.endsWith("/detail-page") ? "/admin/studio/detail"
    : path.endsWith("/ad-video") ? "/admin/studio/ad"
    : path.endsWith("/execution") ? "/admin/studio/execution"
    : groups.flatMap(([,items]) => items).filter(({href,base = href}) =>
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
  return <details ref={menu} className={s.menu} open>
    <summary>☰ 전체 메뉴</summary>
    <nav aria-label="전체 메뉴">
      {groups.map(([label,items]) => <section key={label}>
        <h2>{label}</h2>
        {items.map(i => <Link key={i.href} prefetch={false}
          href={i.href.startsWith("/admin/studio/") && params.size ? i.href + "?" + params : i.href}
          aria-current={active === i.href ? "page" : undefined}
          onClick={() => { if (menu.current && !matchMedia("(min-width: 961px)").matches) menu.current.open = false; }}>
          <span aria-hidden="true">{i.icon}</span>{i.label}
        </Link>)}
      </section>)}
    </nav>
  </details>;
}
