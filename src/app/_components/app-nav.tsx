import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { isAdmin } from "@/features/admin/server";
import { getSessionUser } from "@/server/auth/session";
import styles from "../ui.module.css";
import type { AdminHref } from "../admin/admin-parts";
import { ActiveAdminGroupButtons, ActiveAdminSubnav, AdminGroupButtons, AdminSubnav, AdminSubnavProvider } from "../admin/admin-subnav";
import { ActiveNavLinks, ActiveSettingsLink, NavLinks, SettingsLink } from "./nav-links";
import { ThemeToggle } from "./theme-toggle";

/**
 * 상단 머리글 + 주 메뉴 (AGY S01~S09 공통 머리글).
 * 넓은 화면: 메뉴가 머리글 가운데. 태블릿(641~900px): 메뉴가 둘째 줄. 휴대폰(640px 이하): 메뉴가 화면 아래에 고정되는 탭바(AGY 04 §2.1).
 * 현재 위치 표시는 주소를 읽어야 해서 Suspense 안에서 그린다(그 전에는 표시 없이 같은 메뉴).
 */
export function AppNav({ showDevelopmentDocs = false, adminConsole = false, adminTool }: { showDevelopmentDocs?: boolean; adminConsole?: boolean; adminTool?: AdminHref }) {
  const header = (
    <header className={styles.appHeader}>
      <div className={styles.appHeaderInner}>
        <Link href="/workspace" className={`${styles.brand} ${styles.workspaceBrand}`}>
          {/* AGY 심볼(Plan/AGY-Visual-Assets-20261114). 글자 이름이 옆에 있어 그림은 꾸밈으로 둔다 */}
          <Image src="/brand/logo-symbol.svg" alt="" width={28} height={28} unoptimized priority className={styles.brandMark} />
          {/* 좁은 화면(420px 이하)에서는 글자를 눈으로만 숨기고 화면 읽기 이름은 그대로 둔다(UI-NAV-02) */}
          <span className={styles.brandText}>마케팅 업무실</span>
        </Link>
        <Link href="/admin" className={`${styles.brand} ${styles.adminBrand}`}>
          <Image src="/brand/nadaum/nadaum-logo.svg" alt="NADAUM" width={116} height={22} unoptimized />
          <span className={styles.adminBrandPill}>관리자 콘솔</span>
        </Link>
        <nav aria-label="주 메뉴" className={styles.nav}>
          <Suspense fallback={<NavLinks pathname={null} adminConsole={adminConsole} />}>
            <ActiveNavLinks adminConsole={adminConsole} />
          </Suspense>
          {adminConsole && (
            <Suspense fallback={<AdminGroupButtons pathname={null} />}>
              <ActiveAdminGroupButtons />
            </Suspense>
          )}
          {(adminConsole || showDevelopmentDocs) && (
            <Suspense fallback={null}>
              <DevelopmentDocsLink active={adminTool === "/admin/dev-docs"} />
            </Suspense>
          )}
        </nav>
        {/* ADMIN-TOP-TOOLS-SUBTAB-01: 2줄째는 하나의 동적 서브 바(대시보드 하위·분석도구·SNS·블로그) */}
        {adminConsole && (
          <Suspense fallback={<AdminSubnav pathname={null} accounts={false} />}>
            <ActiveAdminSubnav />
          </Suspense>
        )}
        <div className={styles.headerActions}>
          <Suspense fallback={null}>
            <AdminIdentity />
          </Suspense>
          <Suspense fallback={<SettingsLink pathname={null} />}>
            <ActiveSettingsLink />
          </Suspense>
          <ThemeToggle />
          <form action="/auth/signout" method="post">
            <button type="submit" className={styles.secondaryButton}>
              로그아웃
            </button>
          </form>
        </div>
      </div>
    </header>
  );
  // 주 메뉴 단추와 2줄째가 열린 묶음을 함께 쓴다
  return adminConsole ? <AdminSubnavProvider>{header}</AdminSubnavProvider> : header;
}

/**
 * ADMIN-NAV-IDENTITY-01(주인님 지시 12-05): 「설정」 왼쪽에 관리자에게만 「관리자 / 이메일」.
 * 관리자 판별은 기존 isAdmin, 이메일은 기존 세션. 긴 이메일은 눈으로만 줄이고(…) 전체 값은 글자와 title 에 그대로 둔다.
 * 420px 이하: 「관리자」만(이메일은 화면 읽기·title). 421px 이상: 이메일 폭 = 화면 폭 - 410px(0~220px). 320~1440 넘침 0(측정 근거: 보고서).
 */
async function AdminIdentity() {
  await connection();
  if (!(await isAdmin())) return null;
  const user = await getSessionUser();
  if (!user) return null;
  return (
    <span title={`관리자 ${user.email}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, minWidth: 0, fontSize: "0.8125rem", whiteSpace: "nowrap" }}>
      <strong>관리자</strong>
      {/* 420px 이하는 브랜드 글자처럼 눈으로만 숨긴다(화면 읽기·title 에는 전체 이메일). 그보다 넓으면 남은 폭만큼 보이고 … 로 줄인다 */}
      <span className={styles.brandText} style={{ display: "inline-flex", gap: 4, minWidth: 0 }}>
        <span aria-hidden="true">/</span>
        <span style={{ maxWidth: "clamp(0px, calc(100vw - 410px), 220px)", overflow: "hidden", textOverflow: "ellipsis" }}>{user.email}</span>
      </span>
    </span>
  );
}

async function DevelopmentDocsLink({ active }: { active: boolean }) {
  await connection();
  if (!(await isAdmin())) return null;

  return (
    <Link href="/admin/dev-docs" aria-current={active ? "page" : undefined} prefetch={false} className={`${styles.navLink} ${styles.navDevelopmentDocs}`}>
      <span className={styles.navIcon} aria-hidden="true">📄</span>
      <span>개발 문서 관리</span>
    </Link>
  );
}
