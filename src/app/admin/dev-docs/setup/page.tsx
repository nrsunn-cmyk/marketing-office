import { redirect } from "next/navigation";
import { DEV_PROJECT } from "@/features/dev-docs/contract";
import { getDevOverview } from "@/features/dev-docs/server";
import { ActionForm } from "../../../_components/action-form";
import styles from "../../../ui.module.css";
import { AdminHeader, adminMetadata, requireAdminOr404 } from "../../admin-parts";
import { bootstrapAction } from "../actions";
import { DEV_NOTICE, DevPage } from "../dev-parts";

export const generateMetadata = () => adminMetadata("개발 문서 관리 · 시작");

/**
 * DEV-DOCS-01 최초 등록. 이 프로젝트의 멤버가 아니면 여기로 온다.
 * 멤버가 0명인 프로젝트만 지금 로그인한 관리자를 master 로 등록할 수 있다(최초 설치 관리자). 이미 멤버가 있으면 그 master 에게 요청해야 한다.
 */
export default function DevSetupPage() {
  return (
    <DevPage>
      <Setup />
    </DevPage>
  );
}

async function Setup() {
  await requireAdminOr404();
  if ((await getDevOverview()).ok) redirect("/admin/dev-docs"); // 이미 멤버
  return (
    <>
      <AdminHeader current="/admin/dev-docs" title="개발 문서 관리 시작" lead="이 프로젝트의 멤버가 아니어서 개발 문서를 볼 수 없습니다." notice={DEV_NOTICE} />
      <section className={styles.section} aria-labelledby="setup-title">
        <h2 id="setup-title" className={styles.subtitle}>
          최초 설치 관리자 등록
        </h2>
        <p className={styles.muted}>
          아직 아무도 등록하지 않은 프로젝트라면, 지금 로그인한 계정을 이 프로젝트의 master 로 등록합니다. 이미 멤버가 있으면 등록되지 않으니, 그 프로젝트의 master 에게 멤버 추가를 요청하세요.
        </p>
        <ActionForm action={bootstrapAction} submitLabel="나를 master 로 등록" pendingLabel="등록 중…">
          <div className={styles.field}>
            <label htmlFor="setup-slug">프로젝트 ID</label>
            <input id="setup-slug" name="slug" defaultValue={DEV_PROJECT} readOnly />
          </div>
        </ActionForm>
      </section>
    </>
  );
}
