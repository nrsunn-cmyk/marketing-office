"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import styles from "../ui.module.css";
import ad from "./admin.module.css";

/**
 * ADMIN-TOP-NAV-V2-01(AGY 인계 Design/admin-top-nav-v2-20261214/HANDOFF-FRONT.md, 주인님 12-14 확정):
 * 관리자 머리 1줄째는 「🏠 홈 | 💼 업무 | ⚡ 자동화 | ⚙️ 설정」, 2줄째는 열린 묶음의 하위 메뉴 하나.
 * 홈(대시보드)은 2줄째 없음. 주소가 바뀌면 그 주소의 기본 묶음으로 돌아간다.
 */
export type SubnavGroup = "work" | "automation" | "settings";
/** base: 현재 화면 판정 기준 주소(없으면 href). 이미지 분석은 분석 화면으로 열고 보관함 등 /image 아래 전체에서 켜진다 */
type Item = { href: string; label: string; icon: string; soon?: boolean; base?: string };

export const SUBNAV_ID = "admin-tools-subbar";
export const ACCOUNTS_HREF = "/admin?view=accounts";
/** tone: 통(세그먼트) 배경색. 분석도구는 딥 시안·네이비, SNS/블로그는 딥 마젠타·플럼(주인님 확정) */
type Block = { label: string; tone: "analysis" | "publish"; items: readonly Item[] };
export const AUTOMATION_BLOCKS: readonly Block[] = [
  {
    label: "분석도구",
    tone: "analysis",
    items: [
      { href: "/admin/autokit/image/analyze", base: "/admin/autokit/image", label: "이미지 분석", icon: "🖼️" },
      { href: "/admin/autokit/audio", label: "음악 분석", icon: "🎵" },
      { href: "/admin/autokit/video", label: "영상 분석", icon: "🎥" },
    ],
  },
  {
    label: "SNS/블로그 자동화",
    tone: "publish",
    items: [
      { href: "/admin/autokit/threads", label: "쓰레드", icon: "🧵" },
      { href: "/admin/autokit/insta", label: "인스타", icon: "📸" },
      { href: "/admin/autokit/blog", label: "네이버 블로그", icon: "✍️" },
      { href: "/admin/autokit/tistory", label: "티스토리", icon: "🟠" },
      { href: "/admin/autokit/wordpress", label: "워드프레스", icon: "🔵" },
    ],
  },
];

/** blocks: 2줄째를 이름 붙은 블럭으로 나눠 그린다(ADMIN-SUBNAV-3D-BLOCK-01, 자동화). items 는 전체 항목 */
export const SUBNAV_GROUPS: Record<SubnavGroup, { label: string; nav: string; icon: string; items: readonly Item[]; blocks?: readonly Block[] }> = {
  work: {
    label: "업무",
    nav: "업무 메뉴",
    icon: "💼",
    items: [
      { href: "/admin/inquiries", label: "상담 신청", icon: "📩" },
      { href: "/clients", label: "고객", icon: "🏢" },
      { href: "/projects", label: "프로젝트", icon: "📁" },
      { href: "/assets", label: "자료실", icon: "🗂️" },
      { href: "/results", label: "결과물", icon: "✨" },
      { href: "/quotes", label: "견적 현황", icon: "🧾" },
      { href: "/admin/p3", label: "콘텐츠 제작", icon: "🎬" },
      { href: "/admin/p4", label: "게시·성과", icon: "📈" },
    ],
  },
  automation: {
    label: "자동화",
    nav: "자동화 메뉴",
    icon: "⚡",
    items: AUTOMATION_BLOCKS.flatMap((b) => b.items),
    blocks: AUTOMATION_BLOCKS,
  },
  settings: {
    label: "설정",
    nav: "설정 메뉴",
    icon: "⚙️",
    items: [
      { href: ACCOUNTS_HREF, label: "업무실 계정", icon: "🔑" },
      { href: "/admin/settings", label: "접수·사업자 설정", icon: "🏢" },
      { href: "/admin/legal", label: "약관·처리방침", icon: "📜" },
      { href: "/admin/ops", label: "운영 상태", icon: "🩺" },
      { href: "/admin/audit", label: "활동 기록", icon: "🧾" },
      { href: "/admin/dev-docs", label: "개발 문서", icon: "📚" },
    ],
  },
};
const BUTTON_GROUPS = ["work", "automation", "settings"] as const;

const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);
const WORK_BASES = ["/admin/inquiries", "/admin/projects", "/admin/works", "/clients", "/projects", "/tasks", "/assets", "/results", "/quotes", "/admin/p3", "/admin/p4"];
const SETTINGS_BASES = ["/admin/settings", "/admin/legal", "/admin/ops", "/admin/audit", "/admin/accounts", "/admin/dev-docs"];

/** 주소의 기본 묶음(홈·그 밖은 null). accounts: /admin 이 업무실 계정 보기인지 */
export function subnavGroupOf(pathname: string | null, accounts = false): SubnavGroup | null {
  if (!pathname) return null;
  if (pathname === "/admin") return accounts ? "settings" : null;
  if (under(pathname, "/admin/autokit")) return "automation";
  if (WORK_BASES.some((b) => under(pathname, b))) return "work";
  if (SETTINGS_BASES.some((b) => under(pathname, b))) return "settings";
  return null;
}

/** 서브 메뉴 항목이 지금 화면인지(그 아래 화면 포함: 쓰레드는 /threads/dashboard 로 열린다). 업무실 계정은 /admin?view=accounts 또는 넘김 커서(before)가 있을 때 */
export function isSubnavCurrent(href: string, pathname: string | null, accounts: boolean): boolean {
  if (pathname === null) return false;
  if (href === ACCOUNTS_HREF) return pathname === "/admin" && accounts;
  if (href === "/projects" && under(pathname, "/tasks")) return true;
  return under(pathname, href);
}

/** 단추로 바꾼 묶음은 그 주소에서만 유효하다(다른 화면으로 가면 그 화면 기본값) */
type Toggle = { key: string; open: SubnavGroup | null } | null;
const Ctx = createContext<[Toggle, Dispatch<SetStateAction<Toggle>>] | null>(null);

export function AdminSubnavProvider({ children }: { children: ReactNode }) {
  const state = useState<Toggle>(null);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

function useOpenGroup(pathname: string | null, accounts: boolean) {
  const ctx = useContext(Ctx);
  const [toggle, setToggle] = ctx ?? [null, () => {}];
  const key = `${pathname}|${accounts}`;
  const open = pathname !== null && toggle?.key === key ? toggle.open : subnavGroupOf(pathname, accounts);
  const set = (g: SubnavGroup | null) => pathname !== null && setToggle({ key, open: g });
  return [open, set] as const;
}

/** 1줄째 「홈」 링크 + 「업무」「자동화」「설정」 단추. 같은 단추를 다시 누르면 접는다 */
export function AdminTopMenu({ pathname, accounts }: { pathname: string | null; accounts: boolean }) {
  const [open, set] = useOpenGroup(pathname, accounts);
  const route = subnavGroupOf(pathname, accounts);
  const home = pathname === "/admin" && !accounts;
  return (
    <>
      <Link href="/admin" className={home ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink} aria-current={home ? "page" : undefined}>
        <span className={styles.navIcon} aria-hidden="true">
          🏠
        </span>
        홈
      </Link>
      {BUTTON_GROUPS.map((g) => {
        const on = open === g;
        // 접어도 지금 화면이 든 묶음은 켜진 색으로 둔다
        return (
          <button
            key={g}
            type="button"
            className={on || route === g ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink}
            aria-expanded={on}
            aria-controls={SUBNAV_ID}
            onClick={() => set(on ? null : g)}
          >
            <span className={styles.navIcon} aria-hidden="true">
              {SUBNAV_GROUPS[g].icon}
            </span>
            {SUBNAV_GROUPS[g].label}
          </button>
        );
      })}
    </>
  );
}

function useAccounts() {
  const sp = useSearchParams();
  return sp.get("view") === "accounts" || sp.has("before");
}

export function ActiveAdminTopMenu() {
  return <AdminTopMenu pathname={usePathname()} accounts={useAccounts()} />;
}

/** 머리 2줄째. 열린 묶음이 없으면 숨긴다(단추의 aria-controls 대상은 늘 있다) */
export function AdminSubnav({ pathname, accounts }: { pathname: string | null; accounts: boolean }) {
  const [open, set] = useOpenGroup(pathname, accounts);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && set(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  const group = open ? SUBNAV_GROUPS[open] : null;
  const list = (items: readonly Item[], extra = "") => (
    <ul className={`${ad.tabs} ${extra}`}>
      {items.map((item) => {
        const label = (
          <>
            <span aria-hidden="true">{item.icon}</span> {item.label}
          </>
        );
        if (item.soon)
          return (
            <li key={item.href}>
              <span className={`${ad.tab} ${ad.toolButton} ${ad.navPillSoon}`} aria-disabled="true">
                {label} <span className={ad.soonBadge}>준비 중</span>
              </span>
            </li>
          );
        const current = isSubnavCurrent(item.base ?? item.href, pathname, accounts);
        return (
          <li key={item.href}>
            <Link href={item.href} prefetch={item.href === "/admin/dev-docs" ? false : undefined} className={`${ad.tab} ${ad.toolButton} ${current ? ad.tabActive : ""}`} aria-current={current ? "page" : undefined}>
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
  return (
    <nav id={SUBNAV_ID} aria-label={group?.nav ?? "관리자 하위 메뉴"} className={ad.toolNavigation} hidden={!group}>
      {group &&
        (group.blocks
          ? group.blocks.map((b) => (
              <div key={b.label} role="group" aria-label={b.label} className={ad.subnavBlock}>
                <span className={ad.subnavBlockLabel} aria-hidden="true">
                  {b.label}
                </span>
                {list(b.items, `${ad.segment} ${b.tone === "analysis" ? ad.segmentAnalysis : ad.segmentPublish}`)}
              </div>
            ))
          : list(group.items))}
    </nav>
  );
}

export function ActiveAdminSubnav() {
  return <AdminSubnav pathname={usePathname()} accounts={useAccounts()} />;
}
