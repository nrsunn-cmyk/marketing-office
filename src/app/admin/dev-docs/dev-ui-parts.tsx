import { randomUUID } from "node:crypto";
import Link from "next/link";
import { DOC_CONTENT_MAX, type DevRequest, type DevTaskEvent, type DocSyncState } from "@/features/dev-docs/contract";
import { ActionForm } from "../../_components/action-form";
import styles from "../../ui.module.css";
import { kstDateTime, TableWrap } from "../admin-parts";
import ad from "../admin.module.css";
import { decideRequestAction } from "./actions";
import dd from "./dev.module.css";
import { saveGuideAction } from "./guide-actions";

/**
 * DEV-DOCS-UI-02 화면 부품(받은 값만 그린다 → 독립 시험 가능).
 * - 메뉴 건수 배지, 승인 대기 직접 승인·반려, 결정·CLI 수신 표, 지침 본문 직접 수정.
 * - 문구는 AGY 확인 대상(확정 전 초안).
 */

/** 메뉴 건수 배지 글자: 실제 건수(0 포함). 숫자가 아니면 숨김, 999 초과는 999+ */
export function devTabBadgeText(n: unknown): string | null {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0) return null;
  return n > 999 ? "999+" : String(n);
}

/** 메뉴 옆 건수. 화면 읽기 이름은 「개발 진행 중 3건」 */
export function DevTabBadge({ n, active }: { n: unknown; active: boolean }) {
  const text = devTabBadgeText(n);
  if (!text) return null;
  return (
    <span className={active ? `${ad.tabBadge} ${ad.tabBadgeActive}` : ad.tabBadge} data-dev-count="">
      {text}
      <span className={styles.srOnly}>건</span>
    </span>
  );
}

/** 승인 요청 중 지금 결정할 수 있는 것(대기·보류)만 */
export const pendingApprovals = (rows: DevRequest[]) => rows.filter((r) => r.kind === "approval" && (r.status === "open" || r.status === "on_hold"));

/** 승인 대기 요청마다 바로 승인·반려. 판(version)·멱등 키(idem)를 함께 보내 두 번 눌러도 한 번만 기록된다 */
export function ApprovalQueue({ rows }: { rows: DevRequest[] }) {
  const list = pendingApprovals(rows);
  if (list.length === 0)
    return (
      <div className={styles.emptyState}>
        <strong>결정을 기다리는 승인 요청이 없습니다.</strong>
      </div>
    );
  return (
    <ul className={dd.approvalList} aria-label="결정할 승인 요청">
      {list.map((r) => (
        <li key={r.id} className={dd.approvalCard} data-approval={r.key}>
          <h3 className={styles.subtitle}>
            <Link href={`/admin/dev-docs/requests?key=${encodeURIComponent(r.key)}`}>{r.key}</Link> {r.title}
          </h3>
          <dl className={ad.detailList}>
            <dt>작업</dt>
            <dd>{r.taskKey ? <Link href={`/admin/dev-docs/tasks/${encodeURIComponent(r.taskKey)}`}>{r.taskKey}</Link> : "—"}</dd>
            <dt>요청자 → 대상</dt>
            <dd>
              {r.requesterRole} → {r.targetRole ?? "—"}
            </dd>
            <dt>상태</dt>
            <dd>{r.status === "on_hold" ? "보류" : "대기"} · {kstDateTime(r.updatedAt)}</dd>
          </dl>
          {r.body && <pre className={dd.rawBody}>{r.body}</pre>}
          <div className={dd.grid2}>
            <ActionForm action={decideRequestAction} submitLabel="승인" pendingLabel="승인 중…">
              <input type="hidden" name="idem" value={randomUUID()} />
              <input type="hidden" name="key" value={r.key} />
              <input type="hidden" name="version" value={r.version} />
              <input type="hidden" name="action" value="approve" />
              <div className={styles.field}>
                <label htmlFor={`ap-note-${r.id}`}>승인 메모(선택)</label>
                <textarea id={`ap-note-${r.id}`} name="note" maxLength={2000} />
              </div>
            </ActionForm>
            <ActionForm action={decideRequestAction} submitLabel="반려" pendingLabel="반려 중…" variant="secondary">
              <input type="hidden" name="idem" value={randomUUID()} />
              <input type="hidden" name="key" value={r.key} />
              <input type="hidden" name="version" value={r.version} />
              <input type="hidden" name="action" value="reject" />
              <div className={styles.field}>
                <label htmlFor={`rj-note-${r.id}`}>반려 사유(필수)</label>
                <textarea id={`rj-note-${r.id}`} name="note" required maxLength={2000} />
              </div>
            </ActionForm>
          </div>
        </li>
      ))}
    </ul>
  );
}

export interface ApprovalDelivery {
  key: string;
  taskKey: string | null;
  role: string;
  status: "approved" | "rejected";
  decidedAt: string;
  acknowledgedAt: string | null;
}

/** 결정이 역할 CLI 에 전달됐는지. 수신 시각이 없으면 「수신 대기」 */
export function DeliveryTable({ rows }: { rows: ApprovalDelivery[] }) {
  if (rows.length === 0)
    return (
      <div className={styles.emptyState}>
        <strong>아직 내린 결정이 없습니다.</strong>
      </div>
    );
  return (
    <TableWrap label="결정과 CLI 수신">
      <table className={styles.table}>
        <caption className={styles.srOnly}>결정과 CLI 수신 {rows.length}건</caption>
        <thead>
          <tr>
            <th scope="col">요청</th>
            <th scope="col">작업</th>
            <th scope="col">받는 역할</th>
            <th scope="col">결정</th>
            <th scope="col">결정 시각</th>
            <th scope="col">CLI 수신</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.key}-${r.role}`} data-delivery={r.key}>
              <td data-label="요청">
                <Link href={`/admin/dev-docs/requests?key=${encodeURIComponent(r.key)}`}>{r.key}</Link>
              </td>
              <td data-label="작업">{r.taskKey ? <Link href={`/admin/dev-docs/tasks/${encodeURIComponent(r.taskKey)}`}>{r.taskKey}</Link> : "—"}</td>
              <td data-label="받는 역할">{r.role}</td>
              <td data-label="결정">{r.status === "approved" ? "승인" : "반려"}</td>
              <td data-label="결정 시각">{kstDateTime(r.decidedAt)}</td>
              <td data-label="CLI 수신" className={r.acknowledgedAt ? undefined : dd.waiting}>
                {r.acknowledgedAt ? `수신 ${kstDateTime(r.acknowledgedAt)}` : "수신 대기"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * 지침 본문 직접 수정. baseSha 는 화면이 연 판(DevDoc.sha256). 그사이 원문이 바뀌면 서버가 충돌로 막는다.
 * 저장한 내용은 DB 원본에 먼저 들어가고, 저장소 파일에는 역할 CLI pull 로 반영된다(DEV-DOCS-GUIDE-EDIT-02).
 */
export function GuideEditForm({ path, baseSha, content, syncState }: { path: string; baseSha: string | null | undefined; content: string | null; syncState?: DocSyncState }) {
  if (!baseSha || content === null)
    return <p className={styles.muted}>원문을 아직 읽지 못해 본문을 직접 고칠 수 없습니다. 원문을 다시 동기화한 뒤 시도해 주세요.</p>;
  return (
    <ActionForm action={saveGuideAction} submitLabel="본문 저장" pendingLabel="저장 중…">
      <input type="hidden" name="path" value={path} />
      <input type="hidden" name="baseSha" value={baseSha} />
      <p className={styles.muted}>
        지금 판({baseSha.slice(0, 12)})을 기준으로 저장합니다. 그사이 다른 곳에서 원문이 바뀌었으면 저장하지 않고 알려 드립니다. 저장소 파일에는 역할 CLI가 받아 갈 때 반영됩니다. 비밀번호·인증 코드·API 키는 적지 마세요.
      </p>
      {syncState === "conflict" && (
        <p className={styles.warnNotice} role="note">
          웹과 파일이 둘 다 바뀌어 파일 쪽 판을 아직 반영하지 못했습니다. 변경 이력의 파일 판을 확인한 뒤 고쳐 주세요.
        </p>
      )}
      <div className={styles.field}>
        <label htmlFor="ge-content">본문</label>
        <textarea id="ge-content" name="content" className={dd.guideEditor} defaultValue={content} required maxLength={DOC_CONTENT_MAX} spellCheck={false} />
      </div>
    </ActionForm>
  );
}

/** CLI 가 이력 근거에 싣는 파일 변경 종류(git 이름 상태 글자) */
export const FILE_CHANGE_LABELS: Record<string, string> = { A: "생성", M: "수정", D: "삭제", T: "종류 변경" };

export interface LinkedFile {
  path: string;
  change: string;
  at: string;
}

/**
 * 작업 이력의 근거에서 연결된 파일(type:file, note A|M|D|T)과 커밋(type:commit)을 모은다.
 * 같은 파일이 여러 번 나오면 가장 늦은 기록 하나, 커밋은 중복 없이 늦은 순.
 */
export function linkedEvidence(events: DevTaskEvent[]): { files: LinkedFile[]; commits: Array<{ ref: string; at: string }> } {
  const files = new Map<string, LinkedFile>();
  const commits = new Map<string, string>();
  for (const e of events) {
    for (const x of e.evidence ?? []) {
      const ref = typeof x?.ref === "string" ? x.ref.trim() : "";
      if (!ref) continue;
      if (x.type === "file") {
        const prev = files.get(ref);
        if (!prev || e.at >= prev.at) files.set(ref, { path: ref, change: typeof x.note === "string" ? x.note.trim().toUpperCase() : "", at: e.at });
      } else if (x.type === "commit") {
        const prev = commits.get(ref);
        if (!prev || e.at > prev) commits.set(ref, e.at);
      }
    }
  }
  return {
    files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)),
    commits: [...commits.entries()].map(([ref, at]) => ({ ref, at })).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)),
  };
}

/** 작업 상세의 「연결된 파일·커밋」. 경로·커밋은 글자 그대로만 보인다 */
export function LinkedFiles({ events }: { events: DevTaskEvent[] }) {
  const { files, commits } = linkedEvidence(events);
  if (files.length === 0 && commits.length === 0)
    return (
      <div className={styles.emptyState}>
        <strong>아직 연결된 파일이나 커밋이 없습니다.</strong>
      </div>
    );
  return (
    <>
      {files.length > 0 && (
        <TableWrap label="연결된 파일">
          <table className={styles.table}>
            <caption className={styles.srOnly}>연결된 파일 {files.length}개</caption>
            <thead>
              <tr>
                <th scope="col">파일</th>
                <th scope="col">변경</th>
                <th scope="col">기록 시각</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.path} data-linked-file={f.change}>
                  <td data-label="파일" className={ad.wrapCell}>
                    <code>{f.path}</code>
                  </td>
                  <td data-label="변경">{FILE_CHANGE_LABELS[f.change] ?? (f.change || "—")}</td>
                  <td data-label="기록 시각">{kstDateTime(f.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {commits.length > 0 && (
        <ul className={ad.pending} aria-label="연결된 커밋">
          {commits.map((c) => (
            <li key={c.ref} data-linked-commit="">
              커밋 <code>{c.ref}</code> · {kstDateTime(c.at)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
