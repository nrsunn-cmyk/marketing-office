import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AdminAiMonthStatus, AdminAiUsageRow } from "@/features/admin/server";

vi.mock("server-only", () => ({}));
vi.mock("./ai-usage.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../admin-parts", () => ({ microUsdToWon: (m: number) => `${Math.round((m / 1_000_000) * 1450).toLocaleString("ko-KR")}원` }));

const { AiUsageSection } = await import("./ai-usage");

const usageRow: AdminAiUsageRow = {
  workspaceId: "w1",
  workspaceName: "업무실 하나",
  provider: "anthropic",
  model: "claude-x",
  runs: 10,
  succeeded: 6,
  rejected: 1,
  refused: 1,
  failed: 1,
  inProgress: 0,
  stuck: 1,
  accepted: 3,
  inputTokens: 12_000,
  outputTokens: 3_400,
  costUsdMicro: 14_800_000,
};
const monthRow: AdminAiMonthStatus = { workspaceId: "w1", workspaceName: "업무실 하나", monthCostUsdMicro: 5_000_000, monthlyCapUsdMicro: 20_000_000, todayRuns: 4, dailyRunsLimit: 30 };
const render = (usage: AdminAiUsageRow[] | null, monthly: AdminAiMonthStatus[] | null, usageNotice?: { kind: "alert" | "neutral"; text: string } | null) =>
  renderToString(createElement(AiUsageSection, { usage, monthly, usageNotice }));

describe("ADM-C2 AI 사용 구역 화면", () => {
  it("KPI 4개, 모델 행, 실패율·멈춤 배지, USD와 원화", () => {
    const html = render([usageRow], [monthRow]);
    for (const t of ["전체 실행", "실패·탈락·거절", "누적 실비용", "입력 / 출력 토큰", "$14.80", "21,460원", "실패율 30.0%", "멈춤 1건", "15.4K", "Anthropic<!-- --> · <!-- -->claude-x"]) expect(html).toContain(t);
  });

  it("월 상한 진행 막대는 progressbar 와 값·이름을 가진다", () => {
    const html = render([usageRow], [monthRow]);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-label="업무실 하나 이번 달 상한 대비 사용"');
    expect(html).toContain('aria-valuenow="25"');
    expect(html).toContain('aria-valuemax="100"');
    expect(html).toContain("오늘 생성 <!-- -->4<!-- --> / <!-- -->30<!-- -->회");
    expect(html).toContain("$20.00");
  });

  it("90% 결정: 주의·상한 도달은 글자 배지와 낭독 값으로도 알린다(색만으로 전달 안 함)", () => {
    const html = render([usageRow], [
      { ...monthRow, workspaceId: "a", workspaceName: "주의 업무실", monthCostUsdMicro: 18_000_000 },
      { ...monthRow, workspaceId: "b", workspaceName: "넘은 업무실", monthCostUsdMicro: 21_000_000 },
      { ...monthRow, workspaceId: "c", workspaceName: "보통 업무실", monthCostUsdMicro: 17_980_000 },
    ]);
    expect(html).toContain('data-level="warn"');
    expect(html).toContain('data-level="over"');
    expect(html).toContain(">주의</span>");
    expect(html).toContain(">상한 도달</span>");
    expect(html).toContain('aria-valuetext="90.0%, 주의"');
    expect(html).toContain('aria-valuetext="105.0%, 상한 도달"');
    expect(html).toContain('aria-valuetext="89.9%"');
    expect(html.match(/>주의<\/span>/g)).toHaveLength(1);
  });

  it("기간 안 0건이면 안내, 조회 실패는 이 구역 안에서만 알린다", () => {
    expect(render([], [monthRow])).toContain("선택한 기간에 AI 문구 생성 기록이 없습니다.");
    const failed = render(null, null, { kind: "alert", text: "기간은 끝일 포함 최대 366일입니다." });
    expect(failed).toContain("기간은 끝일 포함 최대 366일입니다.");
    expect(failed).toContain("이번 달 상한 현황을 불러오지 못했습니다");
  });

  it("QA N2: 위 요약 표가 이미 알린 원인은 AI 구역에서 role=alert 로 다시 알리지 않는다", () => {
    const html = render(null, [monthRow], { kind: "neutral", text: "위 안내를 확인한 뒤 다시 보면 AI 집계가 보입니다." });
    expect(html).toContain("위 안내를 확인한 뒤 다시 보면 AI 집계가 보입니다.");
    expect(html).not.toContain('role="alert"');
  });

  it("주인님 결정 전 기능(경고 % 미리보기, 상한 변경, 알림)은 넣지 않는다", () => {
    const html = render([usageRow], [monthRow]);
    expect(html).not.toMatch(/경고 80%|경고 90%|강조 안 함/);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<input");
  });
});
