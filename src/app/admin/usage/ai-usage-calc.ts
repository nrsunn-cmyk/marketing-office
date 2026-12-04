import type { AdminAiMonthStatus, AdminAiUsageRow } from "@/features/admin/server";

/**
 * ADM-C2 1안(KPI 4카드 + 스플릿) 화면 계산. 서버 계약(46e42c7~438df08) 값을 그대로 더하고 비율만 계산한다.
 * 실패율 = (검사 탈락 + 공급자 거절 + 실패) / 실행. 멈춤(stuck)은 실패율과 따로 센다(인계서 1절 3).
 */

export const failRate = (r: { runs: number; rejected: number; refused: number; failed: number }) =>
  r.runs > 0 ? `${(((r.rejected + r.refused + r.failed) / r.runs) * 100).toFixed(1)}%` : "0.0%";

export const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;

/** 1,234 → 1.2K. 1,000 미만은 그대로 */
export const kTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));

const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

type Sum = Omit<AdminAiUsageRow, "workspaceId" | "workspaceName" | "provider" | "model">;
const ZERO: Sum = { runs: 0, succeeded: 0, rejected: 0, refused: 0, failed: 0, inProgress: 0, stuck: 0, accepted: 0, inputTokens: 0, outputTokens: 0, costUsdMicro: 0 };
const KEYS = Object.keys(ZERO) as Array<keyof Sum>;
const add = (a: Sum, b: Sum): Sum => Object.fromEntries(KEYS.map((k) => [k, a[k] + b[k]])) as unknown as Sum;

export function aiTotals(rows: AdminAiUsageRow[]) {
  const t = rows.reduce<Sum>((s, r) => add(s, r), { ...ZERO });
  return {
    ...t,
    bad: t.rejected + t.refused + t.failed,
    failRate: failRate(t),
    /** 성공한 생성 가운데 채택한 비율 */
    acceptRate: `${pct(t.accepted, t.succeeded).toFixed(1)}%`,
  };
}

export interface ModelRow extends Sum {
  provider: string;
  model: string;
  failRate: string;
  /** 스택 막대 폭(%) — 성공 / 탈락·거절 / 실패·멈춤. 나머지는 진행 중 */
  bar: { ok: number; rejected: number; failed: number };
}

/** 업무실을 합쳐 공급자 × 모델로 묶는다. 실행 0건 조합은 빼고 비용 큰 순 */
export function byModel(rows: AdminAiUsageRow[]): ModelRow[] {
  const m = new Map<string, ModelRow>();
  for (const r of rows) {
    const key = `${r.provider}\u0000${r.model}`;
    const prev = m.get(key);
    const s = add(prev ?? { ...ZERO }, r);
    m.set(key, { ...s, provider: r.provider, model: r.model, failRate: "", bar: { ok: 0, rejected: 0, failed: 0 } });
  }
  return [...m.values()]
    .filter((x) => x.runs > 0)
    .map((x) => ({
      ...x,
      failRate: failRate(x),
      bar: { ok: pct(x.succeeded, x.runs), rejected: pct(x.rejected + x.refused, x.runs), failed: pct(x.failed + x.stuck, x.runs) },
    }))
    .sort((a, b) => b.costUsdMicro - a.costUsdMicro || b.runs - a.runs);
}

export interface MonthRow extends AdminAiMonthStatus {
  /** 이번 달 사용 / 상한(%), 상한이 0이면 0 */
  pct: number;
  /** 진행 막대 폭(0~100) */
  barPct: number;
}

/** 업무실별 이번 달 사용률. 많이 쓴 순 */
export function monthRows(rows: AdminAiMonthStatus[]): MonthRow[] {
  return rows
    .map((r) => {
      const p = pct(r.monthCostUsdMicro, r.monthlyCapUsdMicro);
      return { ...r, pct: p, barPct: Math.min(100, Math.max(0, p)) };
    })
    .sort((a, b) => b.pct - a.pct || b.todayRuns - a.todayRuns);
}

export const PROVIDER_LABEL: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", google: "Google" };
