import { Suspense, type ComponentType, type ReactNode } from "react";
import studio from "../studio.module.css";
import { AppNav } from "@/app/_components/app-nav";
import styles from "@/app/ui.module.css";
import { getSessionUser } from "@/server/auth/session";
import { AdminHeader, requireAdminOr404, type AdminHref } from "../admin-parts";

type Props = {
  base: AdminHref;
  title: string;
  lead: string;
  notice: string;
  theme: string;
  /** 원본 키트 사이드바(없으면 화면이 직접 그린다: 음악 분석 원본처럼) */
  Sidebar?: ComponentType<{ userEmail: string }>;
  /** 원본 (dashboard)/layout 바깥 틀과 본문 클래스 그대로 */
  frame: string;
  body: string;
  children: ReactNode;
};

/** 자동화 도구 공통 틀: 앱 메뉴 → 관리자 확인 → 관리자 머리말 → 원본 키트 레이아웃(왼쪽 사이드바 + 오른쪽 본문) */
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

async function Gate({ base, title, lead, notice, theme, Sidebar, frame, body, children }: Props) {
  await requireAdminOr404();
  // AppNav 와 같은 요청당 캐시(getClaims)를 써서 Auth 서버 왕복을 더 만들지 않는다
  const user = await getSessionUser();
  return (
    <>
      <AdminHeader current={base} title={title} lead={lead} notice={notice} noticeTone="warn" />
      {/* overflow-clip: 모서리만 자르고 스크롤 상자는 만들지 않아 원본 사이드바의 sticky 가 그대로 동작 */}
      <div className={`${studio.tools} autokit ${theme} overflow-clip rounded-2xl ${frame}`}>
        {Sidebar && <Sidebar userEmail={user?.email ?? ""} />}
        <div className={body}>{children}</div>
      </div>
    </>
  );
}
