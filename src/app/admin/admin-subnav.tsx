"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ADMIN_DASHBOARD_PATHS } from "../_components/nav-links";
import styles from "../ui.module.css";
import ad from "./admin.module.css";

/**
 * ADMIN-TOP-TOOLS-SUBTAB-01(AGY 인계 Design/admin-top-tools-subtab-20261214/HANDOFF-FRONT.md, 주인님 12-14 지시):
 * 관리자 머리 2줄째를 하나의 동적 서브 바로. 대시보드 화면 → 대시보드 하위 7개, 「분석도구」·「SNS·블로그」 단추 → 그 묶음.
 * 다른 메뉴 화면은 2줄째 없음. 주소가 바뀌면 그 주소의 기본 묶음으로 돌아간다.
 */
export type SubnavGroup = "dashboard" | "analysis" | "publish";
type Item = { href: string; label: string; soon?: boolean };

export const SUBNAV_ID = "admin-tools-subbar";
export const SUBNAV_GROUPS: Record<SubnavGroup, { label: string; nav: string; icon: string; items: readonly Item[] }> = {
  dashboard: {
    label: "대시보드",
    nav: "대시보드 하위 메뉴",
    icon: "📊",
    items: [
      { href: "/admin?view=accounts", label: "업무실 계정" },
      { href: "/admin/settings", label: "접수 설정" },
      { href: "/admin/legal", label: "약관·처리방침" },
      { href: "/admin/ops", label: "운영 상태" },
      { href: "/admin/audit", label: "활동 기록" },
      { href: "/admin/p3", label: "콘텐츠 제작 현황" },
      { href: "/admin/p4", label: "게시·성과 현황" },
    ],
  },
  analysis: {
    label: "분석도구",
    nav: "분석도구 메뉴",
    icon: "🔍",
    items: [
      { href: "/admin/autokit/image", label: "이미지 분석" },
      { href: "/admin/autokit/audio", label: "음악 분석" },
      { href: "/admin/autokit/video", label: "영상 분석" },
    ],
  },
  publish: {
    label: "SNS·블로그",
    nav: "SNS·블로그 메뉴",
    icon: "📣",
    items: [
      { href: "/admin/autokit/threads", label: "쓰레드" },
      { href: "/admin/autokit/insta", label: "인스타" },
      { href: "/admin/autokit/blog", label: "블로그" },
      { href: "#tistory", label: "티스토리", soon: true },
      { href: "#wordpress", label: "워드프레스+구글", soon: true },
    ],
  },
};
const BUTTON_GROUPS = ["analysis", "publish"] as const;

/** 주소의 기본 묶음(없으면 null) */
export function subnavGroupOf(pathname: string | null): SubnavGroup | null {
  if (!pathname) return null;
  if (ADMIN_DASHBOARD_PATHS.has(pathname)) return "dashboard";
  const tool = /^\/admin\/autokit\/([a-z]+)/.exec(pathname)?.[1];
  if (tool && ["image", "audio", "video"].includes(tool)) return "analysis";
  if (tool && ["threads", "insta", "blog"].includes(tool)) return "publish";
  return null;
}

/** 서브 메뉴 항목이 지금 화면인지(그 아래 화면 포함: 쓰레드는 /threads/dashboard 로 열린다). 업무실 계정은 /admin?view=accounts 또는 넘김 커서(before)가 있을 때 */
export function isSubnavCurrent(href: string, pathname: string | null, accounts: boolean): boolean {
  if (pathname === null) return false;
  if (href === "/admin?view=accounts") return pathname === "/admin" && accounts;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** 단추로 바꾼 묶음은 그 주소에서만 유효하다(다른 화면으로 가면 그 화면 기본값) */
type Toggle = { path: string; open: SubnavGroup | null } | null;
const Ctx = createContext<[Toggle, Dispatch<SetStateAction<Toggle>>] | null>(null);

export function AdminSubnavProvider({ children }: { children: ReactNode }) {
  const state = useState<Toggle>(null);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

function useOpenGroup(pathname: string | null) {
  const ctx = useContext(Ctx);
  const [toggle, setToggle] = ctx ?? [null, () => {}];
  const open = pathname !== null && toggle?.path === pathname ? toggle.open : subnavGroupOf(pathname);
  const set = (g: SubnavGroup | null) => pathname !== null && setToggle({ path: pathname, open: g });
  return [open, set] as const;
}

/** 주 메뉴 안 「분석도구」「SNS·블로그」 단추. 같은 단추를 다시 누르면 접는다 */
export function AdminGroupButtons({ pathname }: { pathname: string | null }) {
  const [open, set] = useOpenGroup(pathname);
  return (
    <>
      {BUTTON_GROUPS.map((g) => {
        const on = open === g;
        return (
          <button
            key={g}
            type="button"
            className={on ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink}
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

export function ActiveAdminGroupButtons() {
  return <AdminGroupButtons pathname={usePathname()} />;
}

/** 머리 2줄째. 열린 묶음이 없으면 숨긴다(단추의 aria-controls 대상은 늘 있다) */
export function AdminSubnav({ pathname, accounts }: { pathname: string | null; accounts: boolean }) {
  const [open, set] = useOpenGroup(pathname);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && set(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  const group = open ? SUBNAV_GROUPS[open] : null;
  return (
    <nav id={SUBNAV_ID} aria-label={group?.nav ?? "관리자 하위 메뉴"} className={ad.toolNavigation} hidden={!group}>
      {group && (
        <ul className={ad.tabs}>
          {group.items.map((item) => {
            if (item.soon)
              return (
                <li key={item.href}>
                  <span className={`${ad.tab} ${ad.toolButton} ${ad.navPillSoon}`} aria-disabled="true">
                    {item.label} <span className={ad.soonBadge}>준비 중</span>
                  </span>
                </li>
              );
            const current = isSubnavCurrent(item.href, pathname, accounts);
            return (
              <li key={item.href}>
                <Link href={item.href} className={`${ad.tab} ${ad.toolButton} ${current ? ad.tabActive : ""}`} aria-current={current ? "page" : undefined}>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

export function ActiveAdminSubnav() {
  const sp = useSearchParams();
  return <AdminSubnav pathname={usePathname()} accounts={sp.get("view") === "accounts" || sp.has("before")} />;
}
