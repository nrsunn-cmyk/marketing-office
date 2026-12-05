import type { AdminAiMonthStatus, AdminAiUsageRow } from "@/features/admin/server";
import styles from "../../ui.module.css";
import { microUsdToWon } from "../admin-parts";
import { PROVIDER_LABEL, aiTotals, byModel, kTokens, monthRows, usd } from "./ai-usage-calc";
import u from "./ai-usage.module.css";

/**
 * ADM-C2 1안(KPI 4카드 + 스플릿). 명세 Design/admin-ai-usage-20261204/ADM-C2-CONCEPT1-HANDOFF.md.
 * 읽기 전용. 글 원문·키는 서버가 내려 주지 않는다. 경고 %·알림은 주인님 결정 전이라 숫자와 보라 막대만 보인다.
 * usage/monthly 가 null 이면 그 조회만 실패한 것 — 이 구역 안에서만 알리고 위 요약 표는 그대로 둔다.
 */
export function AiUsageSection({ usage, usageNotice, monthly }: { usage: AdminAiUsageRow[] | null; usageNotice?: { kind: "alert" | "neutral"; text: string } | null; monthly: AdminAiMonthStatus[] | null }) {
  const cap = monthly?.find((m) => m.monthlyCapUsdMicro > 0);
  return (
    <section className={styles.section} aria-labelledby="ai-usage">
      <h2 id="ai-usage" className={styles.subtitle}>
        AI 문구 생성 실행 · 비용 · 한도
      </h2>
      <p className={styles.muted}>
        공급자·모델별 실행 집계와 업무실별 월 상한{cap ? `(${usd(cap.monthlyCapUsdMicro)})` : ""}·오늘 한도{cap ? `(${cap.dailyRunsLimit}회)` : ""}. 원화는 어림(1달러 ≈ 1,450원).
      </p>
      {usage === null ? (
        // 같은 원인을 위 요약 표가 이미 알렸으면 중립 문구만(같은 내용을 두 번 낭독하지 않는다, QA N2)
        usageNotice?.kind === "neutral" ? (
          <p className={styles.muted}>{usageNotice.text}</p>
        ) : (
          <p className={styles.error} role="alert">
            {usageNotice?.text ?? "AI 사용 집계를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요."}
          </p>
        )
      ) : (
        <Kpis rows={usage} />
      )}
      <div className={u.split}>
        <ModelPanel rows={usage} />
        <MonthPanel rows={monthly} />
      </div>
    </section>
  );
}

function Kpis({ rows }: { rows: AdminAiUsageRow[] }) {
  const t = aiTotals(rows);
  return (
    <ul className={u.kpis} aria-label="AI 사용 합계">
      <Kpi label="전체 실행" value={`${t.runs.toLocaleString("ko-KR")}회`} note={`성공 ${t.succeeded} · 채택 ${t.accepted} (성공 중 ${t.acceptRate})`} />
      <Kpi label="실패·탈락·거절" value={`${t.bad.toLocaleString("ko-KR")}회`} note={`실패율 ${t.failRate}`} badge={t.stuck > 0 ? `멈춤 ${t.stuck}건` : undefined} />
      <Kpi label="누적 실비용" value={usd(t.costUsdMicro)} note={`약 ${microUsdToWon(t.costUsdMicro)}`} />
      <Kpi label="입력 / 출력 토큰" value={kTokens(t.inputTokens + t.outputTokens)} note={`입력 ${kTokens(t.inputTokens)} / 출력 ${kTokens(t.outputTokens)}`} />
    </ul>
  );
}

function Kpi({ label, value, note, badge }: { label: string; value: string; note: string; badge?: string }) {
  return (
    <li className={u.kpi}>
      <span className={u.kpiLabel}>{label}</span>
      <span className={u.kpiValue}>{value}</span>
      <span className={u.kpiNote}>
        {note}
        {badge && <span className={`${u.badge} ${u.badgeErr}`}>{badge}</span>}
      </span>
    </li>
  );
}

function ModelPanel({ rows }: { rows: AdminAiUsageRow[] | null }) {
  const models = rows ? byModel(rows) : [];
  return (
    <div className={u.panel}>
      <h3 className={u.panelTitle}>공급자 × 모델별 실행 · 상태 · 비용</h3>
      {rows === null ? (
        <p className={styles.muted}>집계를 불러오지 못해 표시할 수 없습니다.</p>
      ) : models.length === 0 ? (
        <p className={styles.muted}>선택한 기간에 AI 문구 생성 기록이 없습니다.</p>
      ) : (
        <ul className={u.list}>
          {models.map((m) => (
            <li key={`${m.provider}/${m.model}`} className={u.item}>
              <div className={u.itemHead}>
                <span className={u.name}>
                  <span className={u.dot} data-provider={m.provider} aria-hidden="true" />
                  {PROVIDER_LABEL[m.provider] ?? m.provider} · {m.model}
                </span>
                <span className={u.num}>
                  {usd(m.costUsdMicro)} <span className={u.sub}>약 {microUsdToWon(m.costUsdMicro)}</span>
                </span>
              </div>
              {/* 막대는 아래 숫자를 그림으로 옮긴 것이라 읽기 프로그램에는 숨긴다 */}
              <div className={u.stack} aria-hidden="true">
                <i className={u.segOk} data-provider={m.provider} style={{ width: `${m.bar.ok}%` }} />
                <i className={u.segWarn} style={{ width: `${m.bar.rejected}%` }} />
                <i className={u.segErr} style={{ width: `${m.bar.failed}%` }} />
              </div>
              <p className={u.detail}>
                실행 {m.runs} · 성공 {m.succeeded} · 채택 {m.accepted} · 탈락 {m.rejected} · 거절 {m.refused} · 실패 {m.failed}
                {m.inProgress > 0 && ` · 진행 중 ${m.inProgress}`}
                <span className={u.badge}>실패율 {m.failRate}</span>
                {m.stuck > 0 && <span className={`${u.badge} ${u.badgeErr}`}>멈춤 {m.stuck}건</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MonthPanel({ rows }: { rows: AdminAiMonthStatus[] | null }) {
  const list = rows ? monthRows(rows) : [];
  return (
    <div className={u.panel}>
      <h3 className={u.panelTitle}>업무실별 월 상한 · 오늘 횟수</h3>
      {rows === null ? (
        <p className={styles.error} role="alert">
          이번 달 상한 현황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      ) : list.length === 0 ? (
        <p className={styles.muted}>업무실이 없습니다.</p>
      ) : (
        <ul className={u.list}>
          {list.map((m) => (
            <li key={m.workspaceId} className={u.item} data-level={m.level}>
              <div className={u.itemHead}>
                <span className={u.name}>{m.workspaceName}</span>
                <span className={u.badges}>
                  {/* 90% 결정: 색만으로 알리지 않고 글자 배지를 함께 둔다 */}
                  {m.level !== "ok" && <span className={`${u.badge} ${m.level === "over" ? u.badgeErr : u.badgeWarn}`}>{m.level === "over" ? "상한 도달" : "주의"}</span>}
                  <span className={u.badge}>
                    {m.pct.toFixed(1)}% ({usd(m.monthCostUsdMicro)} / {usd(m.monthlyCapUsdMicro)})
                  </span>
                </span>
              </div>
              <div
                className={u.progress}
                role="progressbar"
                aria-label={`${m.workspaceName} 이번 달 상한 대비 사용`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(m.barPct)}
                aria-valuetext={`${m.pct.toFixed(1)}%${m.level === "over" ? ", 상한 도달" : m.level === "warn" ? ", 주의" : ""}`}
              >
                <i style={{ width: `${m.barPct}%` }} />
              </div>
              <p className={u.detail}>
                약 {microUsdToWon(m.monthCostUsdMicro)} · 오늘 생성 {m.todayRuns} / {m.dailyRunsLimit}회
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
