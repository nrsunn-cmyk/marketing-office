import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ChannelConnectionView } from "@/features/execution/channels";

/** DEC24-CHANNEL-UI-01: 외부 채널 연결 1안(카드 그리드 + 인라인 설정) — 배지·예산 검사·키 비노출·준비 중 칸 */
vi.mock("./execution.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { ChannelConnectGrid, DEC24_COPY, budgetProblem, channelBadges } = await import("./channel-connect-grid");

const conn = (over: Partial<ChannelConnectionView> = {}): ChannelConnectionView => ({
  id: "c1",
  channel: "search_ad",
  status: "connected",
  accountLabel: "나다움 공식 검색광고",
  endpointUrl: "https://api.example.com/ads",
  metricsUrl: "",
  monthlyBudgetWon: 300000,
  perRunLimitWon: 50000,
  lastCheckedAt: null,
  lastErrorCode: null,
  ...over,
});
const noop = async () => ({ ok: true, message: "", errors: {} }) as never;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("배지", () => {
  it("연결 안 됨 / 연결됨(실행 가능)+키 등록됨 / 정지면 외부 실행 정지됨 / 오류 / 티스토리 수동 게시", () => {
    expect(channelBadges("crm", undefined, false).map((b) => b.label)).toEqual(["연결 안 됨"]);
    expect(channelBadges("search_ad", conn({ status: "disconnected" }), false).map((b) => b.label)).toEqual(["연결 안 됨"]);
    expect(channelBadges("search_ad", conn(), false).map((b) => b.label)).toEqual(["연결됨 (실행 가능)", "키 등록됨 · 화면 비노출"]);
    expect(channelBadges("search_ad", conn(), true).map((b) => b.label)).toEqual(["외부 실행 정지됨", "키 등록됨 · 화면 비노출"]);
    expect(channelBadges("search_ad", conn({ status: "error" }), false)[0].label).toBe("연결 확인 필요");
    expect(channelBadges("tistory", undefined, false).map((b) => b.label)).toEqual(["수동 게시"]);
  });
});

describe("유료 채널 예산 검사", () => {
  it("유료는 둘 다 1원 이상, 1건 ≤ 월. 무료는 검사 없음", () => {
    expect(budgetProblem(true, 0, 0)).toBe("required");
    expect(budgetProblem(true, 100, 0)).toBe("required");
    expect(budgetProblem(true, 100, 200)).toBe("over");
    expect(budgetProblem(true, 100, 100)).toBeNull();
    expect(budgetProblem(false, 0, 0)).toBeNull();
  });
});

describe("화면", () => {
  const html = renderToString(createElement(ChannelConnectGrid, { connections: [conn()], notConnected: noop })).replaceAll("<!-- -->", "");
  const t = text(html);

  it("채널 카드 4장(한글 이름), 처음엔 고객 관리가 눌린 상태이고 설정 칸을 가리킨다", () => {
    expect(html.match(/<button type="button"[^>]*aria-pressed=/g)).toHaveLength(4);
    for (const n of ["고객 관리", "검색 광고", "SNS", "티스토리"]) expect(t).toContain(n);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-channel="crm"/);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(t).toContain("고객 관리 설정");
    expect(html).toMatch(/aria-controls="[^"]+-panel"/);
  });

  it("내부 코드(search_ad·social_api)를 글자로 보이지 않는다", () => {
    expect(t).not.toMatch(/search_ad|social_api|tistory_manual/);
  });

  it("키 칸은 type=password·autoComplete=new-password, 저장된 키 값을 싣지 않고 비노출 안내", () => {
    expect(html).toMatch(/type="password"[^>]*autoComplete="new-password"|autoComplete="new-password"[^>]*type="password"/i);
    expect(t).toContain(DEC24_COPY.fields.keyHint);
  });

  it("서버에 없는 칸(외부 계정 ID·허용 범위·자동 수집)은 꺼져 있고 준비 중 안내, 허용 범위는 지금 실행까지 열린다고 사실대로 알림", () => {
    expect(html.match(/<fieldset[^>]*disabled/g)).toHaveLength(2);
    expect(html).toMatch(/<input[^>]*id="dc-crm-extid"[^>]*disabled/);
    expect(t).toContain("지금은 연결하면 실행까지 가능하니");
    expect(html).not.toContain('name="accessScope"');
  });

  it("정지 배너는 정지일 때만(role=status)", () => {
    expect(t).not.toContain(DEC24_COPY.hold);
    const h = renderToString(createElement(ChannelConnectGrid, { connections: [], notConnected: noop, executionHeld: true }));
    expect(h).toMatch(/role="status"[^>]*>현재 외부 채널 실제 실행이 정지되어/);
  });

  it("연결 안 된 고객 관리 설정에는 연결 끊기가 없다", () => {
    expect(t).not.toContain(DEC24_COPY.disconnectSummary);
  });
});
