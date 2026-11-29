import type { InquiryFollowup } from "@/features/admin/inquiry-notes";
import { ActionForm } from "../../_components/action-form";
import type { FormState } from "../../_components/form-state";
import styles from "../../ui.module.css";
import { kstDateTime } from "../admin-parts";
import ad from "../admin.module.css";
import { INQ_COPY as C } from "./inquiry-copy";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/**
 * ADM-A1 상담 상세 칸의 「다음 연락일」과 「상담 메모」. 데이터를 받아 그리기만 한다(조회는 page.tsx).
 * - 메모 본문은 관리자가 적은 글자라 <bdi> 로 격리하고 줄바꿈만 살린다(링크·HTML 로 바꾸지 않는다).
 * - 폼에 key 를 주지 않는다: 저장 뒤 다시 그려져도 성공 안내가 남는다(ActionForm 이 성공하면 입력만 비운다).
 */
export function InquiryFollowupPanel({
  inquiryId,
  followup,
  today,
  noteAction,
  nextAction,
  noteDeleteAction,
}: {
  inquiryId: string;
  followup: InquiryFollowup | null;
  /** 한국 날짜 오늘(YYYY-MM-DD). 날짜 칸 최소값·지남 표시에 쓴다 */
  today: string;
  noteAction: Action;
  nextAction: Action;
  /** 메모 지우기(없으면 삭제 단추를 그리지 않는다) */
  noteDeleteAction?: Action;
}) {
  if (!followup)
    return (
      <p className={styles.error} role="alert">
        {C.followupError}
      </p>
    );
  const next = followup.nextContactOn;
  return (
    <>
      <section className={ad.followupBlock} aria-labelledby="inq-next">
        <h3 id="inq-next" className={ad.followupHeading}>
          {C.nextHeading}
        </h3>
        <p className={next ? undefined : styles.muted} data-testid="inq-next-value">
          {next ? C.nextNow(next, next < today) : C.nextNone}
        </p>
        <ActionForm action={nextAction} submitLabel={C.nextSubmit} pendingLabel={C.nextPending} variant="secondary">
          <input type="hidden" name="id" value={inquiryId} />
          <input type="hidden" name="expected" value={next ?? ""} />
          <div className={styles.field}>
            <label htmlFor="inq-next-date">{C.nextLabel}</label>
            <input id="inq-next-date" name="date" type="date" min={today} defaultValue={next && next >= today ? next : ""} aria-describedby="inq-next-hint" />
            <p id="inq-next-hint" className={styles.muted}>
              {C.nextHint}
            </p>
          </div>
        </ActionForm>
        {next && (
          <ActionForm action={nextAction} submitLabel={C.nextClear} pendingLabel={C.nextClearPending} variant="secondary">
            <input type="hidden" name="id" value={inquiryId} />
            <input type="hidden" name="expected" value={next} />
            <input type="hidden" name="clear" value="1" />
          </ActionForm>
        )}
      </section>

      <section className={ad.followupBlock} aria-labelledby="inq-notes">
        <h3 id="inq-notes" className={ad.followupHeading}>
          {followup.notes.length ? `${C.notesHeading} ${followup.notes.length}개` : C.notesHeading}
        </h3>
        <ActionForm action={noteAction} submitLabel={C.noteSubmit} pendingLabel={C.notePending} variant="secondary">
          <input type="hidden" name="id" value={inquiryId} />
          <div className={styles.field}>
            <label htmlFor="inq-note-body">{C.noteLabel}</label>
            <textarea id="inq-note-body" name="body" rows={3} maxLength={1000} required aria-describedby="inq-note-hint" />
            <p id="inq-note-hint" className={styles.muted}>
              {C.noteHint(1000)}
            </p>
          </div>
        </ActionForm>
        {followup.notes.length === 0 ? (
          <p className={styles.muted}>{C.notesEmpty}</p>
        ) : (
          <ol className={ad.noteList} aria-label={C.notesHeading}>
            {followup.notes.map((n) => (
              <li key={n.id}>
                <bdi className={`${ad.userText} ${ad.userBlock}`}>{n.body}</bdi>
                <span className={ad.subLine}>{C.noteBy(n.authorEmail, kstDateTime(n.createdAt))}</span>
                {noteDeleteAction && (
                  // 2단계 확인: 「삭제」를 펼쳐야 실제 삭제 단추가 보인다(자바스크립트 없이도 동작)
                  <details className={ad.noteDelete}>
                    <summary>{C.noteDeleteOpen}</summary>
                    <p className={styles.muted}>{C.noteDeleteConfirm}</p>
                    <ActionForm action={noteDeleteAction} submitLabel={C.noteDeleteSubmit} pendingLabel={C.noteDeletePending} variant="secondary">
                      <input type="hidden" name="noteId" value={n.id} />
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
