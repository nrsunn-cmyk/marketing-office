import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getAdminOpsStatus, listAdminMembers } from "@/features/admin/batch1";
import { AppNav } from "../../_components/app-nav";
import styles from "../../ui.module.css";
import { AdminHeader, adminMetadata, kstDateTime, requireAdminOr404 } from "../admin-parts";
import ad from "../admin.module.css";
import { listNotifyOutbox } from "@/features/admin/notify";
import { dispatchNowAction, retryNotifyAction } from "../notify-actions";
import { AdminList } from "./admin-list";
import { NotifyOutbox } from "./notify-outbox";
import { opsItems, opsSummary, type OpsTone } from "./ops-view";

export const generateMetadata = () => adminMetadata("운영 상태");

const TONE: Record<OpsTone, string> = { ok: "정상", warn: "살펴볼 것", danger: "바로 고칠 것", info: "참고" };
const toneClass = (t: OpsTone) => ({ ok: ad.opsOk, warn: ad.opsWarn, danger: ad.opsDanger, info: ad.opsInfo })[t];

/** ADMIN-BATCH1-UI-01 관리자 ⑧ 운영 상태판(ADM-C1). 키 값은 어디에도 보이지 않는다(일치 여부만). 관리자가 아니면 404 */
export default function AdminOpsPage() {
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
          <Ops />
        </Suspense>
      </main>
    </>
  );
}

async function Ops() {
  await requireAdminOr404();
  const [r, admins, outbox] = await Promise.all([getAdminOpsStatus(), listAdminMembers(), listNotifyOutbox(30)]);
  if ((!r.ok && r.code === "NOT_FOUND") || (!admins.ok && admins.code === "NOT_FOUND")) notFound();

  return (
    <>
      <AdminHeader current="/admin/ops" title="운영 상태" lead="상담 접수·예약 작업·계정·DB 버전을 한눈에 봅니다. 상담이 들어오지 않으면 「상담 서명 키」부터 보세요." />
      {!r.ok ? (
        <p className={styles.error} role="alert">
          {r.message}
        </p>
      ) : (
        <OpsBody status={r.data} />
      )}
      <NotifyOutbox rows={outbox.ok ? outbox.data : null} dispatchAction={dispatchNowAction} retryAction={retryNotifyAction} />
      <AdminList rows={admins.ok ? admins.data : null} />
    </>
  );
}

function OpsBody({ status }: { status: Parameters<typeof opsItems>[0] }) {
  const items = opsItems(status);
  const sum = opsSummary(items);
  return (
    <section className={styles.section} aria-labelledby="ops-list">
      <p className={`${ad.opsSummary} ${toneClass(sum.tone)}`} role={sum.tone === "danger" ? "alert" : "status"}>
        {sum.text}
      </p>
      <h2 id="ops-list" className={styles.subtitle}>
        항목별 상태 <span className={styles.muted}>(확인 {kstDateTime(status.checkedAt || null)})</span>
      </h2>
      <ul className={ad.opsGrid}>
        {items.map((i) => (
          <li key={i.key} className={`${ad.opsCard} ${toneClass(i.tone)}`}>
            <span className={ad.opsLabel}>{i.label}</span>
            <strong className={ad.opsValue}>{i.value}</strong>
            <span className={ad.opsTone}>{TONE[i.tone]}</span>
            <span className={styles.muted}>{i.note}</span>
          </li>
        ))}
      </ul>
      <p className={styles.muted}>
        접수 켜기·끄기는 <Link href="/admin/settings">접수 설정</Link>에서 바꿉니다. 이 화면을 새로 고치면 다시 확인합니다.
      </p>
    </section>
  );
}
