import { randomUUID } from "node:crypto";
import Link from "next/link";
import { REQUEST_ACTION_LABELS, REQUEST_KIND_LABELS, REQUEST_KINDS, REQUEST_STATUS_LABELS, REQUEST_STATUSES, requestActions } from "@/features/dev-docs/contract";
import { getDevRequest, listDevRequests } from "@/features/dev-docs/server";
import { ActionForm } from "../../../_components/action-form";
import styles from "../../../ui.module.css";
import { adminMetadata, kstDateTime } from "../../admin-parts";
import ad from "../../admin.module.css";
import { checkRevisionAction, createRequestAction, decideRequestAction, setMemberAction } from "../actions";
import dd from "../dev.module.css";
import { DevHeader, DevPage, ListError, RequestTable, requestKindLabel, requestStatusLabel, requireDev, str, taskHref } from "../dev-parts";

export const generateMetadata = () => adminMetadata("개발 문서 · 관리자 실행요청");

/** DEV-DOCS-01 관리자 실행요청(직접 주소 /admin/dev-docs/requests): 목록·거르기, ?key= 상세·처리, 새 요청, 멤버·역할 */
export default function DevRequestsPage({ searchParams }: PageProps<"/admin/dev-docs/requests">) {
  return (
    <DevPage>
      <Body searchParams={searchParams} />
    </DevPage>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/admin/dev-docs/requests">["searchParams"] }) {
  const sp = await searchParams;
  const o = await requireDev();
  const status = str(sp.status) || "pending";
  const list = await listDevRequests({ status: status === "all" ? null : status, kind: str(sp.kind), role: str(sp.role) });
  const key = str(sp.key);
  const detail = key ? await getDevRequest(key) : null;
  return (
    <>
      <DevHeader
        current="/admin/dev-docs/requests"
        title="관리자 실행요청"
        lead="사람의 확인·실행이 필요한 승인, 관리자 직접 실행(로그인·설치·운영 작업), 문서 수정안, 역할 메모입니다. 업무 화면과 같은 요청 ID를 씁니다."
      />

      {detail && (detail.ok ? <RequestDetail r={detail.data} /> : <ListError message={detail.message} />)}

      <section className={styles.section} aria-labelledby="rq-list">
        <h2 id="rq-list" className={styles.subtitle}>
          요청 목록 {list.ok ? <span className={styles.muted}>({list.data.length}건)</span> : null}
        </h2>
        <form className={ad.filters} aria-label="요청 거르기" action="/admin/dev-docs/requests">
          <div className={styles.field}>
            <label htmlFor="rq-status">상태</label>
            <select id="rq-status" name="status" defaultValue={status}>
              <option value="pending">미처리(대기·처리 중·충돌·보류)</option>
              <option value="all">전체</option>
              {REQUEST_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {REQUEST_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label htmlFor="rq-kind">유형</label>
            <select id="rq-kind" name="kind" defaultValue={str(sp.kind)}>
              <option value="">전체</option>
              {REQUEST_KINDS.map((k) => (
                <option key={k} value={k}>
                  {REQUEST_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label htmlFor="rq-role">대상 역할</label>
            <select id="rq-role" name="role" defaultValue={str(sp.role)}>
              <option value="">전체</option>
              {o.roleList.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className={styles.secondaryButton}>
            조회
          </button>
        </form>
        {list.ok ? <RequestTable rows={list.data} label="요청 목록" empty="조건에 맞는 요청이 없습니다." /> : <ListError message={list.message} />}
      </section>

      <section className={styles.section} aria-labelledby="new-request" id="new-request">
        <h2 className={styles.subtitle}>새 요청</h2>
        <p className={styles.muted}>비밀번호·인증 코드·API 키는 적지 마세요(그런 모양이 있으면 저장되지 않습니다). 문서 수정안은 「지침 관리」에서 원문을 열고 만듭니다.</p>
        <ActionForm action={createRequestAction} submitLabel="요청 만들기" pendingLabel="만드는 중…">
          <input type="hidden" name="idem" value={randomUUID()} />
          <div className={dd.grid2}>
            <div className={styles.field}>
              <label htmlFor="nr-kind">유형</label>
              <select id="nr-kind" name="kind" defaultValue="approval">
                <option value="approval">승인(작업 연결 필수)</option>
                <option value="admin_exec">관리자 직접 실행(기록만)</option>
                <option value="role_memo">역할 메모</option>
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="nr-task">연결 작업 ID</label>
              <input id="nr-task" name="taskKey" maxLength={64} defaultValue={str(sp.task)} />
            </div>
            <div className={styles.field}>
              <label htmlFor="nr-target">대상 역할</label>
              <select id="nr-target" name="targetRole" defaultValue="">
                <option value="">없음</option>
                {o.roleList.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className={styles.field}>
            <label htmlFor="nr-title">제목</label>
            <input id="nr-title" name="title" required maxLength={200} />
          </div>
          <div className={styles.field}>
            <label htmlFor="nr-scope">요청 범위(승인·실행 범위)</label>
            <input id="nr-scope" name="scope" maxLength={1000} />
          </div>
          <div className={styles.field}>
            <label htmlFor="nr-body">내용·이유·선행 조건과 영향</label>
            <textarea id="nr-body" name="body" maxLength={4000} />
          </div>
          <fieldset className={dd.choice}>
            <legend>관리자 직접 실행일 때</legend>
            <div className={styles.field}>
              <label htmlFor="nr-act">할 일(구체 행동)</label>
              <input id="nr-act" name="execAction" maxLength={500} placeholder="예: Vercel CLI 로그인" />
            </div>
            <div className={styles.field}>
              <label htmlFor="nr-env">대상 환경</label>
              <input id="nr-env" name="execTarget" maxLength={200} placeholder="예: 로컬 PC, 운영 Supabase" />
            </div>
            <div className={styles.field}>
              <label htmlFor="nr-pre">선행 조건</label>
              <input id="nr-pre" name="execPrecondition" maxLength={500} />
            </div>
            <div className={styles.field}>
              <label htmlFor="nr-ver">결과를 확인할 곳</label>
              <input id="nr-ver" name="execVerifyAt" maxLength={300} placeholder="예: vercel whoami 출력, 대상 앱의 /admin 화면" />
            </div>
          </fieldset>
          <div className={styles.field}>
            <label htmlFor="nr-next">다음 확인 조건(선택)</label>
            <input id="nr-next" name="nextCheck" maxLength={500} />
          </div>
        </ActionForm>
      </section>

      <section className={styles.section} aria-labelledby="rq-members">
        <h2 id="rq-members" className={styles.subtitle}>
          멤버·역할 <span className={styles.muted}>(내 역할 {o.myRole ?? "—"})</span>
        </h2>
        <p className={styles.muted}>
          이 프로젝트를 볼 수 있는 계정과 역할입니다. 멤버가 아니면 전역 관리자라도 볼 수 없습니다. 역할 CLI(<code>scripts/dev-docs-cli.mjs</code>)는 각 세션이 자기 기존 계정으로 로그인하고, 여기서 정한 역할만큼 요청 조회·처리 결과 기록·지침 동기화를 합니다. 별도 토큰은 없습니다.
        </p>
        <ul className={ad.pending} aria-label="멤버 목록">
          {o.members.map((m) => (
            <li key={m.email}>
              {m.email} · {o.roleList.find((r) => r.code === m.role)?.name ?? m.role}
              {m.me ? <span className={styles.muted}> · 나</span> : null}
            </li>
          ))}
        </ul>
        {o.myRole === "master" && (
          <ActionForm action={setMemberAction} submitLabel="멤버 저장" pendingLabel="저장 중…" variant="secondary">
            <div className={dd.grid2}>
              <div className={styles.field}>
                <label htmlFor="mb-email">가입한 계정 이메일</label>
                <input id="mb-email" name="email" type="email" required maxLength={254} autoComplete="off" />
              </div>
              <div className={styles.field}>
                <label htmlFor="mb-role">역할</label>
                <select id="mb-role" name="role" defaultValue="backend">
                  {o.roleList.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                  <option value="remove">멤버에서 빼기</option>
                </select>
              </div>
            </div>
          </ActionForm>
        )}
      </section>
    </>
  );
}

type Detail = Extract<Awaited<ReturnType<typeof getDevRequest>>, { ok: true }>["data"];

function RequestDetail({ r }: { r: Detail }) {
  const actions = requestActions(r.kind, r.status);
  return (
    <section className={styles.section} aria-labelledby="rq-detail">
      <h2 id="rq-detail" className={styles.subtitle}>
        {r.key} {r.title} <span className={styles.muted}>({requestKindLabel(r.kind)} · {requestStatusLabel(r.status)} · 판 {r.version})</span>
      </h2>
      <dl className={ad.detailList}>
        <dt>연결 작업</dt>
        <dd>{r.taskKey ? <Link href={taskHref(r.taskKey)}>{r.taskKey}</Link> : "—"}</dd>
        <dt>요청자 → 대상</dt>
        <dd>
          {r.requesterRole} → {r.targetRole ?? "—"}
        </dd>
        <dt>범위</dt>
        <dd className={ad.wrapCell}>{r.scope ?? "—"}</dd>
        <dt>내용</dt>
        <dd className={ad.wrapCell}>
          <pre className={styles.pre}>{r.body ?? "—"}</pre>
        </dd>
        {r.kind === "admin_exec" && (
          <>
            <dt>할 일 · 대상 환경</dt>
            <dd className={ad.wrapCell}>
              {r.execAction} · {r.execTarget}
            </dd>
            <dt>선행 조건</dt>
            <dd className={ad.wrapCell}>{r.execPrecondition ?? "—"}</dd>
            <dt>결과 확인 장소</dt>
            <dd className={ad.wrapCell}>{r.execVerifyAt}</dd>
          </>
        )}
        {r.kind === "doc_revision" && (
          <>
            <dt>문서 · 기준 판</dt>
            <dd className={ad.wrapCell}>
              <Link href={`/admin/dev-docs/guides?path=${encodeURIComponent(r.docPath ?? "")}`}>{r.docPath}</Link> · {r.baseSha?.slice(0, 12)}
            </dd>
            <dt>변경 줄</dt>
            <dd className={ad.wrapCell}>
              <pre className={styles.pre}>{(r.changes ?? []).map((c) => `${c.end < c.start ? `${c.start - 1}줄 뒤에 끼움` : `${c.start}~${c.end}줄 바꿈`}\n${c.text}`).join("\n---\n")}</pre>
            </dd>
            {r.conflictRanges && (
              <>
                <dt>충돌 줄</dt>
                <dd>{r.conflictRanges.map((x) => `${x.start}~${x.end}`).join(", ")}</dd>
              </>
            )}
            {r.appliedCommit && (
              <>
                <dt>반영</dt>
                <dd>
                  커밋 {r.appliedCommit} · 새 해시 {r.appliedSha?.slice(0, 12)}
                </dd>
              </>
            )}
          </>
        )}
        <dt>판단(승인·반려·보류)</dt>
        <dd>{r.decidedBy ? `${r.decidedBy} · ${kstDateTime(r.decidedAt)}${r.decisionNote ? ` · ${r.decisionNote}` : ""}` : "—"}</dd>
        <dt>실행·처리 결과</dt>
        <dd className={ad.wrapCell}>{r.executedBy ? `${r.executedBy} · ${kstDateTime(r.executedAt)}${r.resultEvidence ? ` · 근거 ${r.resultEvidence}` : ""}` : "—"}</dd>
        <dt>다음 확인</dt>
        <dd className={ad.wrapCell}>{r.nextCheck ?? "—"}</dd>
      </dl>

      {r.kind === "doc_revision" && ["open", "in_progress", "on_hold"].includes(r.status) && (
        <ActionForm action={checkRevisionAction} submitLabel="원문과 충돌 확인" pendingLabel="확인 중…" variant="secondary">
          <input type="hidden" name="idem" value={randomUUID()} />
          <input type="hidden" name="key" value={r.key} />
        </ActionForm>
      )}

      {actions.length > 0 && (
        <ActionForm action={decideRequestAction} submitLabel="처리 기록" pendingLabel="기록 중…">
          <input type="hidden" name="idem" value={randomUUID()} />
          <input type="hidden" name="key" value={r.key} />
          <input type="hidden" name="version" value={r.version} />
          <fieldset className={dd.choice}>
            <legend>처리</legend>
            {actions
              .filter((a) => a !== "conflict")
              .map((a, i) => (
                <label key={a}>
                  <input type="radio" name="action" value={a} defaultChecked={i === 0} /> {REQUEST_ACTION_LABELS[a]}
                </label>
              ))}
          </fieldset>
          <div className={styles.field}>
            <label htmlFor="d-note">메모(반려·보류 사유 필수)</label>
            <textarea id="d-note" name="note" maxLength={2000} />
          </div>
          <div className={styles.field}>
            <label htmlFor="d-ev">결과 근거(관리자 직접 실행 완료는 필수: 직접 확인한 증거)</label>
            <input id="d-ev" name="evidence" maxLength={1000} />
          </div>
          {r.kind === "doc_revision" && (
            <div className={dd.grid2}>
              <div className={styles.field}>
                <label htmlFor="d-commit">반영 커밋(처리 완료 때)</label>
                <input id="d-commit" name="commit" maxLength={40} />
              </div>
              <div className={styles.field}>
                <label htmlFor="d-sha">반영 뒤 문서 해시(sha256)</label>
                <input id="d-sha" name="appliedSha" maxLength={64} />
              </div>
            </div>
          )}
        </ActionForm>
      )}

      <h3 className={styles.subtitle}>처리 이력</h3>
      <ol className={ad.pending} aria-label="요청 처리 이력">
        {r.events.map((e, i) => (
          <li key={i}>
            <strong>{e.kind}</strong> · {e.actor} · {kstDateTime(e.at)}
            {e.note ? <span className={styles.muted}> · {e.note}</span> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
