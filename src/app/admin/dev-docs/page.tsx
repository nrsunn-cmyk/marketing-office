import Link from "next/link";
import { listRequestProjects } from "@/features/admin/request-projects";
import { STAGE_LABELS, STAGES } from "@/features/client-progress/contract";
import { TASK_STATUS_LABELS, TASK_STATUSES } from "@/features/dev-docs/contract";
import styles from "../../ui.module.css";
import { adminMetadata, kstDateTime } from "../admin-parts";
import ad from "../admin.module.css";
import { DevHeader, DevPage, requestHref, requestKindLabel, requestStatusLabel, requireDev, statusLabel, taskHref } from "./dev-parts";

export const generateMetadata = () => adminMetadata("개발 문서 · 한눈에 보기");

/** 상태별 건수 → 해당 목록(필터 적용) 주소 */
const STATUS_HREF: Record<string, string> = {
  planned: "/admin/dev-docs/planned?status=planned",
  rejected: "/admin/dev-docs/planned?status=rejected",
  awaiting_approval: "/admin/dev-docs/approvals",
  in_progress: "/admin/dev-docs/in-progress?status=in_progress",
  in_review: "/admin/dev-docs/in-progress?status=in_review",
  blocked: "/admin/dev-docs/in-progress?status=blocked",
  done: "/admin/dev-docs/done",
};

/** DEV-DOCS-01 ① 한눈에 보기: 상태별 건수, 역할별 현재 작업·마지막 갱신, 오래된 항목, 미처리 요청. 집계는 DB 원본에서 */
export default function DevOverviewPage() {
  return (
    <DevPage>
      <Overview />
    </DevPage>
  );
}

async function Overview() {
  const o = await requireDev();
  const total = TASK_STATUSES.reduce((n, s) => n + (o.counts[s] ?? 0), 0);
  return (
    <>
      <DevHeader current="/admin/dev-docs" title="한눈에 보기" lead={`${o.project.name}의 작업 현황과 다음 결정을 봅니다. 건수를 누르면 그 목록으로 갑니다.`} />

      <section className={styles.section} aria-labelledby="dd-counts">
        <h2 id="dd-counts" className={styles.subtitle}>
          상태별 작업 <span className={styles.muted}>(전체 {total}건)</span>
        </h2>
        {total === 0 ? (
          <div className={styles.emptyState}>
            <strong>아직 작업이 없습니다.</strong>
            <p className={styles.muted}>
              <Link href="/admin/dev-docs/planned#new-task">개발 예정</Link>에서 첫 작업을 만들거나, 역할 CLI로 등록하세요.
            </p>
          </div>
        ) : (
          <ul className={ad.totals} aria-label="상태별 작업 건수">
            {TASK_STATUSES.map((s) => (
              <li key={s}>
                <Link href={STATUS_HREF[s]!}>
                  {TASK_STATUS_LABELS[s]} <strong className={ad.totalValue}>{o.counts[s] ?? 0}</strong>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ClientProjects />

      <section className={styles.section} aria-labelledby="dd-roles">
        <h2 id="dd-roles" className={styles.subtitle}>
          역할별 현재 작업
        </h2>
        <ul className={ad.pending} aria-label="역할별 현재 작업">
          {o.roles.map((r) => (
            <li key={r.code}>
              <Link href={`/admin/dev-docs/in-progress?role=${encodeURIComponent(r.code)}`}>
                <strong>{r.name}</strong>
              </Link>
              {r.session ? <span className={styles.muted}> · {r.session}</span> : null}
              <span className={styles.muted}> · 마지막 갱신 {kstDateTime(r.lastUpdatedAt)}</span>
              {r.current?.length ? (
                <ul>
                  {r.current.map((t) => (
                    <li key={t.key}>
                      <Link href={taskHref(t.key)}>{t.key}</Link> {t.title} <span className={styles.muted}>({statusLabel(t.status)})</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className={styles.muted}> · 진행 중인 작업 없음</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="dd-stale">
        <h2 id="dd-stale" className={styles.subtitle}>
          3일 넘게 갱신되지 않은 작업 <span className={styles.muted}>({o.stale.length}건)</span>
        </h2>
        {o.stale.length === 0 ? (
          <p className={styles.muted}>없습니다.</p>
        ) : (
          <ul className={ad.pending}>
            {o.stale.map((t) => (
              <li key={t.key}>
                <Link href={taskHref(t.key)}>{t.key}</Link> {t.title} <span className={styles.muted}>({statusLabel(t.status)} · {kstDateTime(t.updatedAt)})</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.section} aria-labelledby="dd-requests">
        <h2 id="dd-requests" className={styles.subtitle}>
          미처리 관리자 요청 <span className={styles.muted}>({o.openRequests.length}건)</span>
        </h2>
        {o.openRequests.length === 0 ? (
          <p className={styles.muted}>없습니다.</p>
        ) : (
          <ul className={ad.pending}>
            {o.openRequests.map((q) => (
              <li key={q.key}>
                <Link href={requestHref(q.key)}>{q.key}</Link> {q.title}{" "}
                <span className={styles.muted}>
                  ({requestKindLabel(q.kind)} · {requestStatusLabel(q.status)}
                  {q.targetRole ? ` · 대상 ${q.targetRole}` : ""})
                </span>
              </li>
            ))}
          </ul>
        )}
        <p>
          <Link href="/admin/dev-docs/requests?status=pending">미처리 요청 모두 보기</Link>
        </p>
      </section>
    </>
  );
}

/**
 * CLIENT-PROGRESS-01: 고객 신청 프로젝트 7단계별 수(개발 작업과 섞지 않고 따로). 건수를 누르면 신청 프로젝트 목록으로.
 * 못 읽으면 이 칸만 안내하고 나머지 화면은 그대로 보인다.
 */
async function ClientProjects() {
  const r = await listRequestProjects({ limit: 1 });
  const total = r.ok ? Object.values(r.data.counts).reduce((a, b) => a + (b ?? 0), 0) : 0;
  return (
    <section className={styles.section} aria-labelledby="dd-client-projects">
      <h2 id="dd-client-projects" className={styles.subtitle}>
        고객 프로젝트 현황 <span className={styles.muted}>(전체 {total}개)</span>
      </h2>
      {!r.ok ? (
        <p className={styles.error} role="alert">
          {r.message}
        </p>
      ) : total === 0 ? (
        <p className={styles.muted}>아직 고객 신청 프로젝트가 없습니다. 홈페이지 상담 신청이 들어오면 고른 서비스마다 자동으로 생깁니다.</p>
      ) : (
        <>
          <ul className={ad.totals} aria-label="단계별 고객 프로젝트 수">
            {[...STAGES, "stopped" as const].map((s) => (
              <li key={s}>
                <Link href={`/admin/projects?stage=${s}`}>
                  {STAGE_LABELS[s]} <strong className={ad.totalValue}>{r.data.counts[s] ?? 0}</strong>
                </Link>
              </li>
            ))}
          </ul>
          {r.data.stale > 0 ? (
            <p className={styles.warnNotice} role="note">
              3일 넘게 단계가 그대로인 진행 중 프로젝트 {r.data.stale}개 — <Link href="/admin/projects">신청 프로젝트에서 보기</Link>
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
