import type { AdminMember } from "@/features/admin/batch1";
import styles from "../../ui.module.css";
import { kstDateTime, TableWrap } from "../admin-parts";
import ad from "../admin.module.css";

/** ADM-B3 관리자 명단(읽기만). 추가·삭제는 화면에 두지 않는다 */
export function AdminList({ rows }: { rows: AdminMember[] | null }) {
  return (
    <section className={styles.section} aria-labelledby="admin-list">
      <h2 id="admin-list" className={styles.subtitle}>
        관리자 명단{rows ? ` ${rows.length}명` : ""}
      </h2>
      <p className={styles.muted}>관리자 추가·삭제는 보안을 위해 이 화면에서 하지 않습니다. 필요하면 Supabase SQL Editor에서 운영 절차대로 바꿉니다.</p>
      {rows === null ? (
        <p className={styles.error} role="alert">
          관리자 명단을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      ) : (
        <TableWrap label="관리자 명단">
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">이메일</th>
                <th scope="col">메모</th>
                <th scope="col">관리자 지정</th>
                <th scope="col">마지막 로그인</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a, i) => (
                <tr key={`${a.email ?? "none"}-${i}`}>
                  <td data-label="이메일" className={ad.wrapCell}>
                    {a.email ?? "(계정 없음)"}
                    {a.isMe ? " (나)" : ""}
                  </td>
                  <td data-label="메모" className={ad.wrapCell}>
                    {a.note ?? "—"}
                  </td>
                  <td data-label="관리자 지정">{kstDateTime(a.addedAt)}</td>
                  <td data-label="마지막 로그인">{kstDateTime(a.lastSignInAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </section>
  );
}
