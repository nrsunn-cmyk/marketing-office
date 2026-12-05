import { describe, expect, it } from "vitest";
import type { AdminAiUsageRow } from "@/features/admin/server";
import { AI_COST_WARN_PCT, aiTotals, aiUsageNotice, byModel, failRate, kTokens, monthRows, usd } from "./ai-usage-calc";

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

  it("QA N3: 큰 토큰은 M, B 로 줄이고 단위 경계에서 1000.0K 가 나오지 않는다", () => {
    expect(kTokens(0)).toBe("0");
    expect(kTokens(1_000)).toBe("1.0K");
    expect(kTokens(999_949)).toBe("999.9K");
    expect(kTokens(999_950)).toBe("1.0M");
    expect(kTokens(1_000_000)).toBe("1.0M");
    expect(kTokens(2_500_000)).toBe("2.5M");
    expect(kTokens(999_999_999)).toBe("1.0B");
    expect(kTokens(3_100_000_000)).toBe("3.1B");
    for (const n of [999_950, 1_000_000_000, 123_456_789_012]) expect(kTokens(n)).not.toMatch(/^1000\.0|\d{4,}\.\dK/);
  });

  it("QA N1·N2: 조회 실패 안내 — 권한 오류는 일반 문구, 기간 오류는 그대로, 요약 표가 이미 알렸으면 중립", () => {
    expect(aiUsageNotice({ ok: true }, true)).toBeNull();
    expect(aiUsageNotice({ ok: false, code: "NOT_FOUND", message: "페이지를 찾을 수 없습니다." }, true)).toEqual({ kind: "alert", text: "AI 사용 집계를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." });
    expect(aiUsageNotice({ ok: false, code: "ERROR", message: "관리자 정보를 불러오지 못했습니다." }, true)?.text).not.toContain("페이지를 찾을 수 없습니다");
    expect(aiUsageNotice({ ok: false, code: "VALIDATION", message: "날짜를 확인해 주세요." }, true)).toEqual({ kind: "alert", text: "날짜를 확인해 주세요." });
    expect(aiUsageNotice({ ok: false, code: "VALIDATION", message: "날짜를 확인해 주세요." }, false)?.kind).toBe("neutral");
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

  it("주인님 결정 80%: 79.9 ok, 80 주의, 100 상한 도달, 상한 0 은 ok", () => {
    expect(AI_COST_WARN_PCT).toBe(80);
    const base = { workspaceName: "w", todayRuns: 0, dailyRunsLimit: 30, monthlyCapUsdMicro: 20_000_000 };
    const level = (cost: number, cap = 20_000_000) => monthRows([{ ...base, workspaceId: "x", monthCostUsdMicro: cost, monthlyCapUsdMicro: cap }])[0]!.level;
    expect(level(15_980_000)).toBe("ok"); // 79.9%
    expect(level(16_000_000)).toBe("warn"); // 80%
    expect(level(18_000_000)).toBe("warn"); // 90%
    expect(level(19_999_999)).toBe("warn");
    expect(level(20_000_000)).toBe("over"); // 100%
    expect(level(25_000_000)).toBe("over");
    expect(level(5_000_000, 0)).toBe("ok"); // 상한 0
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
