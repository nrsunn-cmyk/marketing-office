import { Suspense, type ReactNode } from "react";
import { AppNav } from "@/app/_components/app-nav";
import styles from "@/app/ui.module.css";
import { SideNav, type SideNavGroup } from "@/features/autokit/shared/side-nav";
import { AdminHeader, requireAdminOr404, type AdminHref } from "../admin-parts";

type Props = {
  base: AdminHref;
  title: string;
  lead: string;
  notice: string;
  theme: string;
  /** 원본 왼쪽 메뉴 제목 아래 한 줄 */
  sub: string;
  light?: boolean;
  nav: readonly SideNavGroup[];
  children: ReactNode;
};

/** 자동화 도구 공통 틀: 앱 메뉴 → 관리자 확인 → 관리자 머리말 → 원본처럼 왼쪽 도구 메뉴 + 오른쪽 화면 */
export function ToolShell(props: Props) {
  return (
    <>
      <AppNav adminConsole adminTool={props.base} />
      <main className={`${styles.page} ${styles.wide}`} style={{ maxWidth: 1760 }}>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              불러오는 중…
            </p>
          }
        >
          <Gate {...props} />
        </Suspense>
      </main>
    </>
  );
}

async function Gate({ base, title, lead, notice, theme, sub, light, nav, children }: Props) {
  await requireAdminOr404();
  return (
    <>
      <AdminHeader current={base} title={title} lead={lead} notice={notice} />
      <div className={`autokit ${theme} rounded-2xl p-3 sm:p-5 md:flex md:items-start md:gap-6 md:p-6`}>
        <SideNav label={`${title} 메뉴`} title={title} sub={sub} light={light} groups={nav} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </>
  );
}
