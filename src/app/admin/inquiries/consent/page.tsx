import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { listConsentVersions } from "@/features/admin/consent";
import { AppNav } from "../../../_components/app-nav";
import styles from "../../../ui.module.css";
import { AdminHeader, adminMetadata, requireAdminOr404 } from "../../admin-parts";
import { ConsentVersionsView } from "./consent-view";

export const generateMetadata = () => adminMetadata("동의 문구 판");

/** ADM-D3 공개 상담 개인정보 동의 문구 판(관리자). 공개 상담 탭 아래 화면 */
export default function ConsentVersionsPage() {
  return (
    <>
      <AppNav adminConsole />
      <main className={`${styles.page} ${styles.wide} ${styles.touchPage}`}>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              불러오는 중…
            </p>
          }
        >
          <Body />
        </Suspense>
      </main>
    </>
  );
}

async function Body() {
  await requireAdminOr404();
  const r = await listConsentVersions();
  if (!r.ok && r.code === "NOT_FOUND") notFound();
  return (
    <>
      <AdminHeader
        current="/admin/inquiries"
        title="동의 문구 판"
        lead="홈페이지 상담 폼의 개인정보 동의 문구가 바뀔 때마다 판으로 남깁니다. 상담마다 어느 판에 동의했는지 함께 저장됩니다."
      />
      <p>
        <Link href="/admin/inquiries">공개 상담으로 돌아가기</Link>
      </p>
      <ConsentVersionsView rows={r.ok ? r.data : null} />
    </>
  );
}
