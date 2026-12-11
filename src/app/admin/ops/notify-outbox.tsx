import Link from "next/link";
import type { NotifyRow } from "@/features/admin/notify";
import { ActionForm } from "../../_components/action-form";
import type { FormState } from "../../_components/form-state";
import styles from "../../ui.module.css";
import { kstDateTime, TableWrap } from "../admin-parts";
import ad from "../admin.module.css";
import { NOTIFY_STATUS } from "../settings/notify-mask";
import n from "../settings/notify.module.css";

const CHANNEL: Record<NotifyRow["channel"], string> = { email: "메일", sms: "문자", kakao: "카카오톡", client_sms: "고객 문자" };

/** ADM-A3 최근 새 상담 알림(운영 상태 화면). 「지금 보내기」와 실패 건 「다시 보내기」 */
export function NotifyOutbox({ rows, dispatchAction, retryAction }: { rows: NotifyRow[] | null; dispatchAction: (p: FormState, f: FormData) => Promise<FormState>; retryAction: (p: FormState, f: FormData) => Promise<FormState> }) {
  return (
    <section className={styles.section} aria-labelledby="notify-outbox">
      <h2 id="notify-outbox" className={styles.subtitle}>
        새 상담 알림
      </h2>
      <p className={styles.muted}>
        받는 사람·채널은 <Link href="/admin/settings">접수 설정</Link>에서 정합니다. 실패한 알림은 3번까지 다시 보내고, 하루가 지나면 멈춥니다.
      </p>
      <ActionForm action={dispatchAction} submitLabel="지금 보내기" pendingLabel="보내는 중…" variant="secondary" />
      {rows === null ? (
        <p className={styles.error} role="alert">
          알림 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      ) : rows.length === 0 ? (
        <p className={styles.muted}>아직 보낸 알림이 없습니다.</p>
      ) : (
        <TableWrap label="최근 알림">
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">접수 번호</th>
                <th scope="col">채널 · 받는 사람</th>
                <th scope="col">상태</th>
                <th scope="col">시각</th>
                <th scope="col">
                  <span className={ad.srOnly}>다시 보내기</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="접수 번호">{r.refCode}</td>
                  <td data-label="채널 · 받는 사람" className={ad.wrapCell}>
                    {CHANNEL[r.channel]} · {r.recipient}
                  </td>
                  <td data-label="상태" className={ad.wrapCell}>
                    {/* NOTIFY-SETTINGS-1: 상태 글자를 설정 화면 이력과 같은 배지 4색으로 */}
                    <span className={`${n.badge} ${n[NOTIFY_STATUS[r.status].tone]}`}>{NOTIFY_STATUS[r.status].label}</span>
                    {r.attempts > 1 ? ` (${r.attempts}번째)` : ""}
                    {r.lastError && <span className={ad.subLine}>{r.lastError}</span>}
                  </td>
                  <td data-label="시각">{kstDateTime(r.sentAt ?? r.createdAt)}</td>
                  <td data-label="다시 보내기">
                    {r.canRetry && (
                      <ActionForm action={retryAction} submitLabel="다시 보내기" pendingLabel="바꾸는 중…" variant="secondary">
                        <input type="hidden" name="id" value={r.id} />
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </section>
  );
}
