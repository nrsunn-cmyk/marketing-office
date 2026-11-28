"use client";

import { useId } from "react";
import { finalizeQuoteAction } from "@/features/quotes/actions";
import { ActionForm } from "../../_components/action-form";
import styles from "../../ui.module.css";
import { QUOTE_FINALIZE_COPY } from "./quote-dirty";
import { useUnsaved } from "./unsaved-changes";

/**
 * 견적 확정 단추 (UX-SCENARIO-AUDIT-07 Q1).
 * 견적 작성 표가 저장하지 않은 변경을 알리면(unsaved-changes), 확정 단추를 막고 먼저 저장하라고 안내한다.
 * 확정은 마지막으로 저장한 초안 기준이라, 고친 채로 확정하면 옛 초안에 번호가 붙기 때문이다.
 */
export function QuoteFinalizeForm({ taskId, versionId }: { taskId: string; versionId: string }) {
  const dirty = useUnsaved();
  const noteId = useId();
  return (
    <>
      {dirty && (
        <p id={noteId} className={styles.warnNotice} role="status" data-quote-unsaved="">
          {QUOTE_FINALIZE_COPY.unsaved}
        </p>
      )}
      <ActionForm
        action={finalizeQuoteAction}
        submitLabel="확정하고 견적 번호 받기"
        pendingLabel="확정 중…"
        blocked={dirty}
        blockedReasonId={dirty ? noteId : undefined}
      >
        <input type="hidden" name="taskId" value={taskId} />
        <input type="hidden" name="versionId" value={versionId} />
      </ActionForm>
    </>
  );
}
