import { describe, expect, it } from "vitest";
import type { AdminAiUsageRow } from "@/features/admin/server";
import { aiTotals, byModel, failRate, kTokens, monthRows, usd } from "./ai-usage-calc";

const row = (o: Partial<AdminAiUsageRow>): AdminAiUsageRow => ({
  workspaceId: "w1",
  workspaceName: "업무실",
  provider: "anthropic",
  model: "m1",
  runs: 0,
  succeeded: 0,
  rejected: 0,
  refused: 0,
  failed: 0,
  inProgress: 0,
  stuck: 0,
  accepted: 0,
  inputTokens: 0,
  outputTokens: 0,
  costUsdMicro: 0,
  ...o,
});

describe("ADM-C2 AI 사용량 화면 계산", () => {
  it("실패율은 (탈락+거절+실패)/실행, 멈춤은 넣지 않는다, 0건은 0.0%", () => {
    expect(failRate({ runs: 8, rejected: 1, refused: 1, failed: 0 })).toBe("25.0%");
    expect(failRate({ runs: 0, rejected: 0, refused: 0, failed: 0 })).toBe("0.0%");
    const t = aiTotals([row({ runs: 10, succeeded: 6, rejected: 1, refused: 1, failed: 1, stuck: 1, accepted: 3 })]);
    expect(t.failRate).toBe("30.0%");
    expect(t.stuck).toBe(1);
    expect(t.acceptRate).toBe("50.0%");
  });

  it("금액, 토큰 표시", () => {
    expect(usd(14_800_000)).toBe("$14.80");
    expect(usd(0)).toBe("$0.00");
    expect(kTokens(999)).toBe("999");
    expect(kTokens(12_345)).toBe("12.3K");
  });

  it("업무실을 합쳐 공급자×모델로 묶고, 0건은 빼고, 비용 큰 순", () => {
    const rows = [
      row({ workspaceId: "a", provider: "openai", model: "g", runs: 2, succeeded: 2, costUsdMicro: 100 }),
      row({ workspaceId: "b", provider: "openai", model: "g", runs: 2, succeeded: 1, failed: 1, costUsdMicro: 100 }),
      row({ workspaceId: "a", provider: "anthropic", model: "c", runs: 1, succeeded: 1, costUsdMicro: 500 }),
      row({ workspaceId: "a", provider: "google", model: "z", runs: 0 }),
    ];
    const m = byModel(rows);
    expect(m.map((x) => `${x.provider}/${x.model}`)).toEqual(["anthropic/c", "openai/g"]);
    expect(m[1]).toMatchObject({ runs: 4, succeeded: 3, failed: 1, costUsdMicro: 200, failRate: "25.0%" });
    expect(m[1]!.bar).toEqual({ ok: 75, rejected: 0, failed: 25 });
  });

  it("월 상한 사용률, 막대는 0~100으로 자르고, 상한 0이면 0", () => {
    const base = { workspaceId: "w", workspaceName: "w", todayRuns: 0, dailyRunsLimit: 30 };
    const m = monthRows([
      { ...base, workspaceId: "a", monthCostUsdMicro: 5_000_000, monthlyCapUsdMicro: 20_000_000 },
      { ...base, workspaceId: "b", monthCostUsdMicro: 25_000_000, monthlyCapUsdMicro: 20_000_000 },
      { ...base, workspaceId: "c", monthCostUsdMicro: 1, monthlyCapUsdMicro: 0 },
    ]);
    expect(m.map((x) => [x.workspaceId, x.pct, x.barPct])).toEqual([
      ["b", 125, 100],
      ["a", 25, 25],
      ["c", 0, 0],
    ]);
  });
});
