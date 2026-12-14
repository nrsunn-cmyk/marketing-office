"use client";

import { useActionState, useSyncExternalStore } from "react";
import { CopyButton } from "../../_components/copy-button";
import { useHydrated } from "../../_components/use-hydrated";
import styles from "../../ui.module.css";
import type { InviteState } from "./client-invite-actions";
import c from "./client-invite.module.css";

const noop = () => () => {};

/** 초대 링크 만들기 폼. 만든 링크는 이 화면 상태에만 있고 새로 고치면 사라진다(다시 볼 수 없음) */
export function ClientInviteForm({
  inquiryId,
  full,
  action,
}: {
  inquiryId: string;
  /** 연결 계정 5개 상한 */
  full: boolean;
  action: (prev: InviteState, fd: FormData) => Promise<InviteState>;
}) {
  const [state, formAction, pending] = useActionState(action, {} as InviteState);
  const hydrated = useHydrated();
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  return (
    <form action={formAction} className={styles.form}>
      <input type="hidden" name="id" value={inquiryId} />
      <div className={styles.field}>
        <label htmlFor="inq-invite-email">초대할 고객 이메일</label>
        <input id="inq-invite-email" name="email" type="email" maxLength={254} required disabled={full} autoComplete="off" aria-describedby={full ? "inq-invite-full" : "inq-invite-hint"} />
        <p id="inq-invite-hint" className={styles.muted}>
          기한 7일 · 같은 이메일로 다시 만들면 이전 대기 초대는 자동 취소됩니다.
        </p>
      </div>
      {full && (
        <p id="inq-invite-full" className={c.limit} role="alert">
          상담당 고객 계정 상한(5개)에 도달했습니다. 새 담당자를 초대하려면 기존 연결 계정 중 1곳의 연결을 먼저 끊어 주세요.
        </p>
      )}
      {state.message && (
        <p className={styles.error} role="alert">
          {state.message}
        </p>
      )}
      <button type="submit" className={styles.button} disabled={pending || !hydrated || full}>
        {pending ? "만드는 중…" : "초대 링크 만들기 (7일 유효)"}
      </button>
      {state.joinPath && !pending && (
        <div className={c.once} role="status">
          <strong>링크는 지금 한 번만 보입니다 (DB 원문 미저장)</strong>
          <code id="inq-invite-link" className={c.link}>
            {origin + state.joinPath}
          </code>
          <CopyButton targetId="inq-invite-link" label="링크 복사" />
        </div>
      )}
    </form>
  );
}
