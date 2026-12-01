import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ChannelConnectionView } from "@/features/execution/channels";
import type { ChannelSetting } from "@/features/execution/channel-settings-contract";

/** DEC24-CHANNEL-UI-01: 외부 채널 연결 1안(카드 그리드 + 인라인 설정) — 배지·예산 검사·키 비노출·허용 범위·사실대로 안내 */
vi.mock("./execution.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { ChannelConnectGrid, DEC24_COPY, budgetProblem, channelBadges } = await import("./channel-connect-grid");
const { displayStatus: displayStatusView } = await import("@/features/execution/channel-settings-contract");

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
const setting = (over: Partial<ChannelSetting> = {}): ChannelSetting => ({
  channel: "search_ad",
  status: "connected",
  keySaved: true,
  accountLabel: "나다움 공식 검색광고",
  externalAccountHint: "12**89",
  accessScope: "read_only",
  metricsSchedule: "off",
  monthlyBudgetWon: 300000,
  perRunLimitWon: 50000,
  lastCheckedAt: null,
  lastErrorCode: null,
  updatedAt: null,
  ...over,
});
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("상태·배지(Backend 계약 displayStatus 사용)", () => {
  it("끊김·키 없음 → 연결 안 됨, 실행 허용 → 정지면 외부 실행 정지됨/아니면 실행 가능, 그 밖 → 읽기 전용", () => {
    expect(displayStatusView({ status: "disconnected", keySaved: true, accessScope: "execute" }, false)).toBe("not_connected");
    expect(displayStatusView({ status: "connected", keySaved: false, accessScope: "execute" }, false)).toBe("not_connected");
    expect(displayStatusView({ status: "connected", keySaved: true, accessScope: "execute" }, true)).toBe("hold_blocked");
    expect(displayStatusView({ status: "connected", keySaved: true, accessScope: "execute" }, false)).toBe("connected_active");
    expect(displayStatusView({ status: "connected", keySaved: true, accessScope: "read_only" }, true)).toBe("connected_readonly");
  });

  it("배지 글자: 상태 + 키 등록됨, 오류면 연결 확인 필요, 티스토리는 수동 게시, 설정 없음은 연결 안 됨", () => {
    expect(channelBadges("crm", undefined, true).map((b) => b.label)).toEqual(["연결 안 됨"]);
    expect(channelBadges("search_ad", setting(), true).map((b) => b.label)).toEqual(["연결됨 (읽기 전용)", "키 등록됨 · 화면 비노출"]);
    expect(channelBadges("search_ad", setting({ accessScope: "execute" }), true).map((b) => b.label)).toEqual(["외부 실행 정지됨", "키 등록됨 · 화면 비노출"]);
    expect(channelBadges("search_ad", setting({ status: "error" }), false).map((b) => b.label)).toContain("연결 확인 필요");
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
  const html = renderToString(
    createElement(ChannelConnectGrid, { connections: [conn()], settings: [setting()], executionHeld: true }),
  ).replaceAll("<!-- -->", "");
  const t = text(html);

  it("채널 카드 4장(한글 이름), 처음엔 고객 관리가 눌린 상태이고 설정 칸을 가리킨다", () => {
    expect(html.match(/<button type="button"[^>]*aria-pressed=/g)).toHaveLength(4);
    for (const n of ["고객 관리", "검색 광고", "SNS", "티스토리"]) expect(t).toContain(n);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-channel="crm"/);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(t).toContain("고객 관리 설정");
    expect(html).toMatch(/aria-controls="[^"]+-panel"/);
  });

  it("검색 광고 카드: 읽기 전용 + 키 등록됨 배지, 내부 코드는 글자로 안 보임", () => {
    expect(t).toContain("연결됨 (읽기 전용)");
    expect(t).toContain("키 등록됨 · 화면 비노출");
    expect(t).not.toMatch(/search_ad|social_api|tistory_manual|read_only/);
  });

  it("정지 배너는 정지일 때만(role=status)", () => {
    expect(html).toMatch(/role="status"[^>]*>현재 외부 채널 실제 실행이 정지되어/);
    const h = renderToString(createElement(ChannelConnectGrid, { connections: [] }));
    expect(h).not.toContain(DEC24_COPY.hold);
  });

  it("키 칸은 type=password·autoComplete=new-password, 비노출 안내. 연결 안 된 고객 관리는 허용 범위 대신 「키를 저장해 연결한 뒤」 안내, 끊기 없음", () => {
    expect(html).toMatch(/type="password"[^>]*autoComplete="new-password"|autoComplete="new-password"[^>]*type="password"/i);
    expect(t).toContain(DEC24_COPY.fields.keyHint);
    expect(t).toContain(DEC24_COPY.notes.optLocked);
    expect(html).not.toContain('name="accessScope"');
    expect(t).not.toContain(DEC24_COPY.disconnectSummary);
  });
});

describe("연결된 유료 채널 설정 칸(검색 광고)", () => {
  const render = (st: ChannelSetting, c = conn()) =>
    renderToString(createElement(ChannelConnectGrid, { connections: [c], settings: [st], executionHeld: true, initialChannel: "search_ad" })).replaceAll("<!-- -->", "");

  it("허용 범위 라디오(읽기 전용 선택), 외부 계정 ID 는 가린 값만 안내, 자동 수집 라디오, 사실대로 안내 2줄, 연결 끊기 있음", () => {
    const h = render(setting());
    const t = text(h);
    expect(h).toMatch(/name="accessScope" checked="" value="read_only"/);
    expect(h.match(/name="accessScope"/g)).toHaveLength(2);
    expect(h).toMatch(/placeholder="12\*\*89"[^>]*name="externalAccountId"/);
    expect(t).toContain("지금 저장된 값: 12**89 (가린 값)");
    expect(h).toMatch(/name="metricsSchedule" checked="" value="off"/);
    expect(t).toContain(DEC24_COPY.notes.scope);
    expect(t).toContain(DEC24_COPY.notes.collect);
    expect(t).toContain(DEC24_COPY.disconnectSummary);
    expect(t).toContain("API 키 / 시크릿 교체 (바꿀 때만 입력)");
  });

  it("저장된 한도가 없는데 실행 허용이면 role=alert 로 막는다", () => {
    const h = render(setting({ accessScope: "execute", monthlyBudgetWon: 0, perRunLimitWon: 0 }), conn({ monthlyBudgetWon: 0, perRunLimitWon: 0 }));
    expect(h).toMatch(/role="alert"[^>]*>유료 채널의 「실행 허용」은 월 예산 상한과/);
    expect(h).toMatch(/role="alert"[^>]*>유료 채널은 월 예산 상한과 1건 최대 집행액을 1원 이상/);
  });
});

describe("서버·클라이언트 경계(Tester QA-DEC24-CHANNEL-UI-01 D1 재발 방지)", () => {
  it("서버 쪽 패널은 클라이언트 부품 ChannelConnectGrid 에 서버 동작(actions.*)과 값만 넘기고 일반 함수(notConnected 등)는 넘기지 않는다", () => {
    const src = readFileSync(join(process.cwd(), "src/app/projects/[projectId]/execution/execution-channels-panel.tsx"), "utf8");
    const start = src.indexOf("<ChannelConnectGrid");
    const block = src.slice(start, src.indexOf("/>", start));
    const props = [...block.matchAll(/\b(\w+)=\{([^}]*)\}/g)].map((m) => [m[1], m[2]!.trim()] as const);
    expect(props.length).toBeGreaterThan(0);
    for (const [name, value] of props) {
      const isAction = /^actions\.\w+$/.test(value);
      const isValue = /externalBoard|channelSettings|executionHeld/.test(value);
      expect(isAction || isValue, `${name}=${value}`).toBe(true);
    }
    expect(block).not.toMatch(/notConnected/);
  });
});

