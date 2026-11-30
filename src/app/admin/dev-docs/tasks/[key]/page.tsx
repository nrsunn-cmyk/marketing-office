import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DEPLOY_LABELS, TASK_STATUS_LABELS, TASK_TRANSITIONS } from "@/features/dev-docs/contract";
import { getDevTask } from "@/features/dev-docs/server";
import { ActionForm } from "../../../../_components/action-form";
import styles from "../../../../ui.module.css";
import { adminMetadata, kstDateTime } from "../../../admin-parts";
import ad from "../../../admin.module.css";
import dd from "../../dev.module.css";
import { deployAction, transitionAction } from "../../actions";
import { DevHeader, DevPage, programName, RequestTable, requireDev, roleName, statusLabel } from "../../dev-parts";
import { LinkedFiles } from "../../dev-ui-parts";
import { TaskForm } from "../../task-form";

export const generateMetadata = () => adminMetadata("개발 문서 · 작업");

/** DEV-DOCS-01 작업 상세: 내용·상태 전환(근거·검수자)·배포 상태·연결 요청·이력 */
export default function DevTaskPage({ params }: PageProps<"/admin/dev-docs/tasks/[key]">) {
  return (
    <DevPage>
      <Body params={params} />
    </DevPage>
  );
}

const TRANSITION_HINT: Partial<Record<string, string>> = {
  in_review: "결과 제출: 근거(커밋·PR·시험 로그)를 한 줄에 하나씩 적어야 합니다.",
  done: "완료 판정: 검수자와 근거가 필요합니다. 판정 뒤 배포 상태는 따로 기록합니다.",
  blocked: "차단: 막힌 이유와 재개 조건을 적어 주세요.",
  rejected: "반려: 사유를 적어 주세요.",
  awaiting_approval: "승인 대기로 보낸 뒤 「관리자 실행요청」에서 승인 요청을 만드세요.",
};

async function Body({ params }: { params: PageProps<"/admin/dev-docs/tasks/[key]">["params"] }) {
  const { key } = await params;
  const o = await requireDev();
  const r = await getDevTask(decodeURIComponent(key));
  if (!r.ok) notFound();
  const t = r.data;
  const next = TASK_TRANSITIONS[t.status];
  return (
    <>
      <DevHeader current={t.status === "done" ? "/admin/dev-docs/done" : t.status === "awaiting_approval" ? "/admin/dev-docs/approvals" : ["planned", "rejected"].includes(t.status) ? "/admin/dev-docs/planned" : "/admin/dev-docs/in-progress"} title={`${t.key} ${t.title}`} lead={`상태 ${statusLabel(t.status)} · 판 ${t.version} · 마지막 갱신 ${kstDateTime(t.updatedAt)}`} />

      <section className={styles.section} aria-labelledby="t-facts">
        <h2 id="t-facts" className={styles.subtitle}>
          작업 내용
        </h2>
        <dl className={ad.detailList}>
          <dt>담당</dt>
          <dd>
            {roleName(o, t.role)}
            {t.session ? ` · ${t.session}` : ""} <span className={styles.muted}>(담당 예정 {roleName(o, t.plannedRole)})</span>
          </dd>
          <dt>프로그램·카테고리</dt>
          <dd>
            {programName(o, t.program)}
            {t.category ? ` · ${t.category}` : ""}
          </dd>
          <dt>우선순위</dt>
          <dd>{t.priority}</dd>
          <dt>선행 작업</dt>
          <dd>{t.dependsOn.length ? t.dependsOn.map((d) => (t.openDeps.includes(d) ? `${d}(미완료)` : d)).join(", ") : "—"}</dd>
          <dt>허용 파일·실행 범위</dt>
          <dd className={ad.wrapCell}>
            <pre className={styles.pre}>{[t.scopeFiles, t.scopeExec].filter(Boolean).join("\n") || "—"}</pre>
          </dd>
          <dt>검수 기준</dt>
          <dd className={ad.wrapCell}>{t.acceptance ?? "—"}</dd>
          <dt>다음 단계</dt>
          <dd>{t.nextStep ?? "—"}</dd>
          {t.status === "blocked" && (
            <>
              <dt>막힌 이유</dt>
              <dd className={ad.wrapCell}>{t.blockedReason ?? "—"}</dd>
            </>
          )}
          <dt>재개 조건</dt>
          <dd>{t.resumeCondition ?? "—"}</dd>
          <dt>근거</dt>
          <dd className={ad.wrapCell}>{t.resultLinks.length ? t.resultLinks.map((e) => e.ref ?? e.note).filter(Boolean).join(", ") : "—"}</dd>
          <dt>완료 판정</dt>
          <dd>{t.completedAt ? `${kstDateTime(t.completedAt)} · 검수자 ${t.reviewer ?? "—"}` : "—"}</dd>
          <dt>배포</dt>
          <dd>
            {DEPLOY_LABELS[t.deployStatus]}
            {t.deployVersion ? ` · ${t.deployVersion}` : ""}
            {t.deployEvidence ? ` · ${t.deployEvidence}` : ""}
          </dd>
        </dl>
      </section>

      {next.length > 0 && (
        <section className={styles.section} aria-labelledby="t-move">
          <h2 id="t-move" className={styles.subtitle}>
            상태 바꾸기
          </h2>
          <ActionForm action={transitionAction} submitLabel="상태 바꾸기" pendingLabel="바꾸는 중…">
            <input type="hidden" name="idem" value={randomUUID()} />
            <input type="hidden" name="key" value={t.key} />
            <input type="hidden" name="version" value={t.version} />
            <fieldset className={dd.choice}>
              <legend>바꿀 상태</legend>
              {next.map((s, i) => (
                <label key={s}>
                  <input type="radio" name="to" value={s} defaultChecked={i === 0} /> {TASK_STATUS_LABELS[s]}
                  {TRANSITION_HINT[s] ? <span className={styles.muted}> — {TRANSITION_HINT[s]}</span> : null}
                </label>
              ))}
            </fieldset>
            <div className={styles.field}>
              <label htmlFor="t-note">메모(차단·반려 사유, 재개 조건)</label>
              <textarea id="t-note" name="note" maxLength={2000} />
            </div>
            <div className={styles.field}>
              <label htmlFor="t-evidence">근거(한 줄에 하나: 커밋·PR·시험 로그·결과 문서)</label>
              <textarea id="t-evidence" name="evidence" maxLength={4000} />
            </div>
            {next.includes("done") && (
              <div className={styles.field}>
                <label htmlFor="t-reviewer">검수자</label>
                <input id="t-reviewer" name="reviewer" maxLength={60} placeholder="예: master(Codex)" />
              </div>
            )}
          </ActionForm>
        </section>
      )}

      {t.status === "done" && (
        <section className={styles.section} aria-labelledby="t-deploy">
          <h2 id="t-deploy" className={styles.subtitle}>
            배포 상태
          </h2>
          <ActionForm action={deployAction} submitLabel="배포 상태 기록" pendingLabel="기록 중…" variant="secondary">
            <input type="hidden" name="idem" value={randomUUID()} />
            <input type="hidden" name="key" value={t.key} />
            <input type="hidden" name="version" value={t.version} />
            <div className={styles.field}>
              <label htmlFor="t-dep">배포 상태</label>
              <select id="t-dep" name="deploy" defaultValue={t.deployStatus === "none" ? "local" : t.deployStatus}>
                <option value="local">로컬 완료</option>
                <option value="undeployed">미배포</option>
                <option value="deployed">배포 완료</option>
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="t-depv">배포 버전(배포 완료면 필수)</label>
              <input id="t-depv" name="deployVersion" maxLength={100} defaultValue={t.deployVersion ?? ""} placeholder="예: d470c54" />
            </div>
            <div className={styles.field}>
              <label htmlFor="t-depe">배포 근거(배포 완료면 필수)</label>
              <input id="t-depe" name="deployEvidence" maxLength={500} defaultValue={t.deployEvidence ?? ""} placeholder="예: vercel-deploy Run 46248578527" />
            </div>
          </ActionForm>
        </section>
      )}

      <section className={styles.section} aria-labelledby="t-req">
        <h2 id="t-req" className={styles.subtitle}>
          연결된 요청
        </h2>
        <RequestTable rows={t.requests} label="연결된 요청" empty="연결된 요청이 없습니다." />
        <p>
          <Link href={`/admin/dev-docs/requests?task=${encodeURIComponent(t.key)}#new-request`}>이 작업에 요청 만들기</Link>
        </p>
      </section>

      <section className={styles.section} aria-labelledby="t-files">
        <h2 id="t-files" className={styles.subtitle}>
          연결된 파일·커밋 <span className={styles.muted}>(역할 CLI가 이력에 남긴 생성·수정·삭제·종류 변경)</span>
        </h2>
        <LinkedFiles events={t.events} />
      </section>

      <section className={styles.section} aria-labelledby="t-hist">
        <h2 id="t-hist" className={styles.subtitle}>
          이력 <span className={styles.muted}>(배정·전달·수락·착수·결과 제출·검수를 따로 기록)</span>
        </h2>
        <ol className={ad.pending} aria-label="작업 이력">
          {t.events.map((e, i) => (
            <li key={i}>
              <strong>{e.kind}</strong> {e.from || e.to ? `${e.from ? statusLabel(e.from) : "—"} → ${e.to ? statusLabel(e.to) : "—"}` : ""} · {e.actor} · {kstDateTime(e.at)}
              {e.note ? <span className={styles.muted}> · {e.note}</span> : null}
              {e.evidence?.length ? <span className={styles.muted}> · 근거 {e.evidence.map((x) => x.ref ?? x.note).filter(Boolean).join(", ")}</span> : null}
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.section} aria-labelledby="t-edit">
        <h2 id="t-edit" className={styles.subtitle}>
          작업 내용 고치기
        </h2>
        <TaskForm o={o} task={t} />
      </section>
    </>
  );
}
