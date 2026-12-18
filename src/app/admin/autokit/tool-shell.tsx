import { Suspense, type ReactNode } from "react";
import studio from "../studio.module.css";
import { AppNav } from "@/app/_components/app-nav";
import styles from "@/app/ui.module.css";
import { AdminHeader, requireAdminOr404, type AdminHref } from "../admin-parts";
import { ToolVersion } from "./tool-version";

type Props = {
  base: AdminHref;
  title: string;
  lead: string;
  notice: string;
  theme: string;
  /** 원본 (dashboard)/layout 바깥 틀과 본문 클래스 그대로 */
  frame: string;
  body: string;
  children: ReactNode;
};

/** 자동화 도구 공통 틀: 앱 메뉴(도구 링크는 좌측 메뉴 둘째 칸) → 관리자 확인 → 관리자 머리말 → 본문 */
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

async function Gate({ base, title, lead, notice, theme, frame, body, children }: Props) {
  await requireAdminOr404();
  return (
    <>
      <AdminHeader current={base} title={title} titleExtra={<ToolVersion base={base} />} lead={lead} notice={notice} noticeTone="warn" />
      {/* ADMIN-LEFTNAV-SECTIONS-01: 원본 Sidebar(브랜드·링크·계정)는 그리지 않는다. 링크는 좌측 메뉴 서브, 로그아웃은 머리말 한 곳 */}
      <div className={`${studio.tools} autokit ${theme} overflow-clip rounded-2xl ${frame}`}>
        <div className={body}>{children}</div>
      </div>
    </>
  );
}
