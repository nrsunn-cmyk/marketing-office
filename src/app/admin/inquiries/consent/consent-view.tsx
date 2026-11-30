import type { ConsentVersion } from "@/features/admin/consent";
import styles from "../../../ui.module.css";
import ad from "../../admin.module.css";

/** ADM-D3 동의 문구 판 목록(최신 순). 판마다 고지 4요소 원문과 그 판에 동의한 상담 수. 원문은 글자 그대로 */
export function ConsentVersionsView({ rows }: { rows: ConsentVersion[] | null }) {
  if (rows === null)
    return (
      <p className={styles.error} role="alert">
        동의 문구 판을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
      </p>
    );
  if (rows.length === 0) return <p className={styles.muted}>기록된 동의 문구 판이 없습니다.</p>;
  return (
    <ol className={ad.noteList} aria-label="동의 문구 판">
      {rows.map((v, i) => (
        <li key={v.version} id={v.version}>
          <section className={styles.section} aria-labelledby={`cv-${v.version}`}>
            <h2 id={`cv-${v.version}`} className={styles.subtitle}>
              {v.version}
              {i === 0 && v.known ? " (지금 쓰는 판)" : ""}
            </h2>
            <p className={styles.muted}>
              {v.publishedOn ? `${v.publishedOn}부터` : "원문 기록 없음"} · 이 판에 동의한 상담 {v.inquiryCount.toLocaleString("ko-KR")}건
              {v.note ? ` · ${v.note}` : ""}
            </p>
            {v.known ? (
              <dl className={ad.detailList}>
                {(
                  [
                    ["수집·이용 목적", v.purpose],
                    ["수집 항목", v.items],
                    ["보유·이용 기간", v.retention],
                    ["동의 거부 권리 및 불이익", v.refusal],
                  ] as const
                ).map(([k, t]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{t}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className={styles.warnNotice} role="note">
                이 판 이름의 원문이 기록돼 있지 않습니다. 동의 문구를 바꿀 때 새 판을 기록하지 않았을 수 있습니다.
              </p>
            )}
          </section>
        </li>
      ))}
    </ol>
  );
}
