import { Suspense, type ReactNode } from "react";
import { AppNav } from "@/app/_components/app-nav";
import styles from "@/app/ui.module.css";
import { SubNav } from "@/features/autokit/shared/sub-nav";
import { AdminHeader, requireAdminOr404, type AdminHref } from "../admin-parts";

type Props = {
  base: AdminHref;
  title: string;
  lead: string;
  notice: string;
  theme: string;
  items: readonly { href: string; label: string }[];
  children: ReactNode;
};

/** 자동화 도구 공통 틀: 앱 메뉴 → 관리자 확인 → 관리자 머리말 → 도구 안 메뉴 → 원본 화면 */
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

async function Gate({ base, title, lead, notice, theme, items, children }: Props) {
  await requireAdminOr404();
  return (
    <>
      <AdminHeader current={base} title={title} lead={lead} notice={notice} />
      <div className={`autokit ${theme} rounded-2xl p-3 sm:p-5 md:p-6`}>
        <SubNav label={`${title} 화면`} items={items} />
        {children}
      </div>
    </>
  );
}
