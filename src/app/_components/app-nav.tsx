import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { isAdmin } from "@/features/admin/server";
import { getSessionUser } from "@/server/auth/session";
import styles from "../ui.module.css";
import ad from "../admin/admin.module.css";
import type { AdminHref } from "../admin/admin-parts";
import { StudioMenu } from "../admin/studio-menu";
import studio from "../admin/studio.module.css";
import { ActiveNavLinks, ActiveSettingsLink, NavLinks, SettingsLink } from "./nav-links";
import { ThemeToggle } from "./theme-toggle";

/** 일반 업무실은 기존 탐색을 유지하고 관리자만 전체 메뉴를 쓴다. */
export function AppNav({ adminConsole = false }: { adminConsole?: boolean; adminTool?: AdminHref }) {
  if (adminConsole) return <AdminHeader />;
  // 관리자 확인 전에는 업무실 머리를 그린다(일반 사용자에게는 그대로 최종 화면)
  return (
    <Suspense fallback={<Header admin={false} />}>
      <AdminAwareHeader />
    </Suspense>
  );
}

async function AdminAwareHeader() {
  await connection();
  if (!(await isAdmin())) return <Header admin={false} />;
  return <div data-admin-console="" className={ad.theme} style={{ display: "contents" }}><AdminHeader /></div>;
}

function AdminHeader() {
  return <Header admin />;
}

function Header({ admin }: { admin: boolean }) {
  return (
    <header className={admin ? studio.bar : styles.appHeader}>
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
        {admin ? (
          <Suspense fallback={null}><StudioMenu /></Suspense>
        ) : (
          <nav aria-label="주 메뉴" className={styles.nav}>
            <Suspense fallback={<NavLinks pathname={null} />}><ActiveNavLinks /></Suspense>
          </nav>
        )}
        <div className={styles.headerActions}>
          <Suspense fallback={null}>
            <AdminIdentity />
          </Suspense>
          {/* 관리자 머리는 상단 「⚙️ 설정」과 구분해 「내 설정」 */}
          <Suspense fallback={<SettingsLink pathname={null} label={admin ? "내 설정" : "설정"} />}>
            <ActiveSettingsLink label={admin ? "내 설정" : "설정"} />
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
