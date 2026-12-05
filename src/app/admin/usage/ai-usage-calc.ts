import type { AdminAiMonthStatus, AdminAiUsageRow } from "@/features/admin/server";

/**
 * ADM-C2 1안(KPI 4카드 + 스플릿) 화면 계산. 서버 계약(46e42c7~438df08) 값을 그대로 더하고 비율만 계산한다.
 * 실패율 = (검사 탈락 + 공급자 거절 + 실패) / 실행. 멈춤(stuck)은 실패율과 따로 센다(인계서 1절 3).
 */

export const failRate = (r: { runs: number; rejected: number; refused: number; failed: number }) =>
  r.runs > 0 ? `${(((r.rejected + r.refused + r.failed) / r.runs) * 100).toFixed(1)}%` : "0.0%";

export const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;

/** 1,234 → 1.2K, 2,500,000 → 2.5M, 3,100,000,000 → 3.1B. 1,000 미만은 그대로(QA N3: 1,000,000K 처럼 커지지 않게) */
export function kTokens(n: number): string {
  // 0.99995 배부터 올린다: 999,950 이 「1000.0K」가 아니라 「1.0M」이 되게
  for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) if (n >= size * 0.99995) return `${(n / size).toFixed(1)}${unit}`;
  return String(n);
}

/**
 * AI 집계 조회 실패를 화면에 어떻게 알릴지(QA N1·N2).
 * - 같은 기간으로 위 요약 표도 실패했으면 그쪽이 이미 알렸으므로 여기서는 조용한 안내(neutral)만
 * - 날짜·기간 검사(VALIDATION)는 그 문구 그대로, 권한(NOT_FOUND)·그 밖의 오류는 일반 안내(「페이지를 찾을 수 없습니다」를 보이지 않는다)
 */
export function aiUsageNotice(ai: { ok: true } | { ok: false; code: string; message: string }, summaryOk: boolean): { kind: "alert" | "neutral"; text: string } | null {
  if (ai.ok) return null;
  if (!summaryOk) return { kind: "neutral", text: "위 안내를 확인한 뒤 다시 보면 AI 집계가 보입니다." };
  return { kind: "alert", text: ai.code === "VALIDATION" ? ai.message : "AI 사용 집계를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." };
}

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

/** 주인님 최신 결정(2026-12-05, Master msg_3625ac4f314c, 90% 결정 대체): 월 비용이 상한의 80% 이상이면 주의, 100% 이상은 상한 도달(생성은 DB 가 이미 막는다) */
export const AI_COST_WARN_PCT = 80;

export interface MonthRow extends AdminAiMonthStatus {
  /** 이번 달 사용 / 상한(%), 상한이 0이면 0 */
  pct: number;
  /** 진행 막대 폭(0~100) */
  barPct: number;
  /** ok: 80% 미만 / warn: 80~100% 미만 「주의」 / over: 100% 이상 「상한 도달」. 상한이 0이면 ok */
  level: "ok" | "warn" | "over";
}

/** 업무실별 이번 달 사용률. 많이 쓴 순 */
export function monthRows(rows: AdminAiMonthStatus[]): MonthRow[] {
  return rows
    .map((r) => {
      const p = pct(r.monthCostUsdMicro, r.monthlyCapUsdMicro);
      const level: MonthRow["level"] = r.monthlyCapUsdMicro <= 0 ? "ok" : p >= 100 ? "over" : p >= AI_COST_WARN_PCT ? "warn" : "ok";
      return { ...r, pct: p, barPct: Math.min(100, Math.max(0, p)), level };
    })
    .sort((a, b) => b.pct - a.pct || b.todayRuns - a.todayRuns);
}

export const PROVIDER_LABEL: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", google: "Google" };
