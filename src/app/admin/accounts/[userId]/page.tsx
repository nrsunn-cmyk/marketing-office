import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { hasLegalRecords, previewAccountPurge, PURGE_REASON_MAX, purgeBlocker } from "@/features/admin/purge";
import { AppNav } from "../../../_components/app-nav";
import styles from "../../../ui.module.css";
import { AdminHeader, adminMetadata, formatBytes, kstDateTime, requireAdminOr404 } from "../../admin-parts";
import ad from "../../admin.module.css";
import { DangerZone } from "../../danger-zone";
import { purgeAccountAction } from "../actions";

export const generateMetadata = () => adminMetadata("계정 상세");

/** ADM-B2-PURGE-01 계정 상세: 정지 정보 + 맨 아래 접힌 위험 구역(AGY 1안). 정지 목록(/admin)에서 들어온다 */
export default function AdminAccountPage({ params }: PageProps<"/admin/accounts/[userId]">) {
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
          <Account params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Account({ params }: { params: PageProps<"/admin/accounts/[userId]">["params"] }) {
  await requireAdminOr404();
  const { userId } = await params;
  const r = await previewAccountPurge(userId);
  if (!r.ok && r.code === "NOT_FOUND") notFound();
  if (!r.ok) {
    return (
      <p className={styles.error} role="alert">
        {r.message}
      </p>
    );
  }
  const p = r.data;
  const blocker = purgeBlocker(p);
  const legal = hasLegalRecords(p);
  const exportHref = (f: "csv" | "pdf") => `/admin/accounts/${p.userId}/export?format=${f}`;
  return (
    <>
      <AdminHeader current="/admin" title="계정 상세" lead="이용 정지한 계정의 상태와 영구 삭제(계정은 익명 처리)를 다룹니다." notice="영구 삭제는 되돌릴 수 없습니다. 실행 전 견적·거래 기록을 내려받아 따로 보관해 주세요." noticeTone="warn" />
      <p>
        <Link href="/admin" className={ad.tab}>
          ← 가입자·업무실로
        </Link>
      </p>
      <section className={styles.section} aria-labelledby="acc-info">
        <h2 id="acc-info" className={styles.subtitle}>
          계정 정보
        </h2>
        <dl className={ad.dangerCells}>
          <div className={ad.dangerCell}>
            <dt>이메일</dt>
            <dd>{p.email}</dd>
          </div>
          <div className={ad.dangerCell}>
            <dt>이용 상태</dt>
            <dd>
              {p.purgedAt ? `영구 삭제됨 · ${kstDateTime(p.purgedAt)}` : p.suspended ? `이용 정지 · ${kstDateTime(p.suspendedAt)}` : "이용 중"}
              {p.suspended && !p.purgedAt ? <span className={ad.subLine}>{p.daysSuspended ?? 0}일 경과 · 삭제 가능일 {p.eligibleOn ?? "-"}</span> : null}
            </dd>
          </div>
          <div className={ad.dangerCell}>
            <dt>업무실 데이터</dt>
            <dd>
              고객 {p.clients}명 · 프로젝트 {p.projects}개
              <span className={ad.subLine}>전체 {p.rowsTotal.toLocaleString("ko-KR")}건</span>
            </dd>
          </div>
        </dl>
      </section>
      <DangerZone
        summary="위험 구역 · 계정 데이터 영구 삭제 (계정은 익명 처리)"
        blocker={blocker}
        cells={[
          { label: "연쇄 삭제 업무실·프로젝트", value: `${p.rowsTotal.toLocaleString("ko-KR")}건`, sub: `프로젝트 ${p.projects}개 · 고객 ${p.clients}명 · 표 ${p.tables.length}개` },
          { label: "함께 파기되는 저장소 파일", value: `${p.files.count}개`, sub: formatBytes(p.files.bytes) },
          { label: "보존되는 감사 기록", value: `${p.auditKept.toLocaleString("ko-KR")}건`, sub: "업무실 줄은 「삭제된 업무실」로 남습니다" },
        ]}
        exportSlot={
          legal ? (
            <div className={ad.dangerExport}>
              <p className={ad.subLine}>
                삭제 전 견적·거래 기록(PDF·CSV)을 내려받아 별도 보관해 주세요. (견적 {p.records.quotes}건 · 견적 판 {p.records.quoteVersions}건 · 납품 기록 {p.records.deliveryRecords}건)
              </p>
              <a className={ad.neutralButton} href={exportHref("csv")} download>
                견적·거래 기록 내보내기 (CSV)
              </a>
              {p.records.quoteVersions > 0 ? (
                <a className={ad.neutralButton} href={exportHref("pdf")} download>
                  견적서 내보내기 (PDF)
                </a>
              ) : null}
            </div>
          ) : null
        }
        confirmLabel="확인을 위해 대상 이메일 주소를 그대로 입력하세요"
        confirmExpected={p.email}
        confirmCaseInsensitive
        checks={[
          {
            name: "exported",
            label: "견적·거래 기록 내보내기 및 별도 보관을 마쳤습니다.",
            ...(legal ? {} : { autoNote: "보관할 견적·거래 기록이 없습니다(0건). 내보내기 없이 진행할 수 있습니다." }),
          },
          { name: "irreversible", label: "업무실 데이터·파일은 영구 파기되고 계정은 익명 처리(복구 불가)됨을 확인했습니다." },
        ]}
        submitLabel="계정 데이터 영구 삭제 (계정은 익명 처리)"
        reasonMax={PURGE_REASON_MAX}
        hidden={{ userId: p.userId, fingerprint: p.fingerprint }}
        action={purgeAccountAction}
      />
    </>
  );
}
