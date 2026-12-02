import Link from "next/link";
import { SUSPEND_REASON_MAX, type AccountSuspension } from "@/features/admin/suspend";
import { ActionForm } from "../_components/action-form";
import type { FormState } from "../_components/form-state";
import styles from "../ui.module.css";
import { kstDateTime, TableWrap } from "./admin-parts";
import ad from "./admin.module.css";

type Action = (p: FormState, f: FormData) => Promise<FormState>;

/**
 * ADM-B2 「계정 이용 정지」(가입자·업무실 화면 아래). 주인님 결정: 정지해도 자료는 보관, 삭제는 따로.
 * 관리자 계정은 정지할 수 없다(DB 가 거절). 폼에 key 를 주지 않는다(성공 안내 유지).
 */
export function AccountSuspendSection({ rows, suspend, resume }: { rows: AccountSuspension[] | null; suspend: Action; resume: Action }) {
  return (
    <section className={styles.section} aria-labelledby="admin-suspend">
      <h2 id="admin-suspend" className={styles.subtitle}>
        계정 이용 정지{rows ? ` ${rows.length}명` : ""}
      </h2>
      <p className={styles.muted}>
        문제가 생긴 계정의 업무실 이용을 멈춥니다. 정지한 계정은 로그인해도 「이용이 정지된 계정」 안내만 보입니다. 업무실 자료는 지우지 않고 보관하며, 다시 허용하면 그대로 쓸 수 있습니다. 관리자 계정은 정지할 수 없습니다.
      </p>
      <ActionForm action={suspend} submitLabel="이용 정지" pendingLabel="정지하는 중…" variant="secondary">
        <div className={styles.field}>
          <label htmlFor="suspend-email">정지할 계정 이메일</label>
          <input id="suspend-email" name="email" type="email" inputMode="email" autoComplete="off" maxLength={254} required />
        </div>
        <div className={styles.field}>
          <label htmlFor="suspend-reason">사유(선택, {SUSPEND_REASON_MAX}자 이하)</label>
          <input id="suspend-reason" name="reason" type="text" autoComplete="off" maxLength={SUSPEND_REASON_MAX} />
        </div>
      </ActionForm>
      {rows === null ? (
        <p className={styles.error} role="alert">
          정지 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      ) : rows.length === 0 ? (
        <p className={styles.muted}>정지한 계정이 없습니다.</p>
      ) : (
        <TableWrap label="정지한 계정">
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">이메일</th>
                <th scope="col">사유</th>
                <th scope="col">정지 시각 · 관리자</th>
                <th scope="col">
                  <span className={ad.srOnly}>다시 허용</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId}>
                  <td data-label="이메일" className={ad.wrapCell}>
                    {r.email ?? "(계정 없음)"}
                    {/* ADM-B2-PURGE-01: 계정 상세(맨 아래 영구 삭제 위험 구역) */}
                    <Link href={`/admin/accounts/${r.userId}`} className={ad.subLine}>
                      상세·영구 삭제
                    </Link>
                  </td>
                  <td data-label="사유" className={ad.wrapCell}>
                    {r.reason ?? "—"}
                  </td>
                  <td data-label="정지 시각 · 관리자" className={ad.wrapCell}>
                    {kstDateTime(r.suspendedAt)}
                    {r.suspendedBy && <span className={ad.subLine}>{r.suspendedBy}</span>}
                  </td>
                  <td data-label="다시 허용">
                    <ActionForm action={resume} submitLabel="다시 허용" pendingLabel="바꾸는 중…" variant="secondary">
                      <input type="hidden" name="userId" value={r.userId} />
                    </ActionForm>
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
