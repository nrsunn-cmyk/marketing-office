import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** DEC24-CHANNEL-OPTIONS-01 서버 함수(가짜 클라이언트). DB 규칙은 tests/db/channel-connection-options.test.ts */
const st = vi.hoisted(() => ({ calls: [] as Array<{ fn: string; args?: Record<string, unknown> }>, result: {} as Record<string, { data: unknown; error: unknown }> }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      st.calls.push({ fn, args });
      return st.result[fn] ?? { data: null, error: null };
    },
  }),
}));
vi.mock("./channels", () => ({}));
const m = await import("./channel-settings");

let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  st.calls.length = 0;
  st.result = {};
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errSpy.mockRestore());

describe("상태 배지 계산", () => {
  it("키 없음·끊김 → 연결 안 됨, 읽기 전용 → 연결됨(읽기 전용), 실행 허용 → 정지 중이면 정지됨·아니면 실행 가능", () => {
    expect(m.displayStatus({ status: "connected", keySaved: false, accessScope: "execute" }, false)).toBe("not_connected");
    expect(m.displayStatus({ status: "disconnected", keySaved: true, accessScope: "read_only" }, false)).toBe("not_connected");
    expect(m.displayStatus({ status: "connected", keySaved: true, accessScope: "read_only" }, true)).toBe("connected_readonly");
    expect(m.displayStatus({ status: "connected", keySaved: true, accessScope: "execute" }, true)).toBe("hold_blocked");
    expect(m.displayStatus({ status: "connected", keySaved: true, accessScope: "execute" }, false)).toBe("connected_active");
  });
});

describe("목록", () => {
  it("변환, 모르는 채널은 버림", async () => {
    st.result.list_channel_connection_settings = {
      data: [
        { channel: "search_ad", status: "connected", key_saved: true, account_label: "공식", external_account_hint: "123•••890", access_scope: "execute", metrics_schedule: "daily", monthly_budget_won: 500000, per_run_limit_won: 50000, last_checked_at: null, last_error_code: null, updated_at: "t" },
        { channel: "evil", status: "connected" },
      ],
      error: null,
    };
    const r = await m.listChannelSettings();
    expect(r).toEqual({
      ok: true,
      data: [{ channel: "search_ad", status: "connected", keySaved: true, accountLabel: "공식", externalAccountHint: "123•••890", accessScope: "execute", metricsSchedule: "daily", monthlyBudgetWon: 500000, perRunLimitWon: 50000, lastCheckedAt: null, lastErrorCode: null, updatedAt: "t" }],
    });
  });
});

describe("옵션 저장", () => {
  it("입력 검사는 DB 를 부르기 전에, 빈 외부 ID 는 null", async () => {
    for (const bad of [
      { channel: "tistory", accessScope: "read_only", metricsSchedule: "off" },
      { channel: "crm", accessScope: "all", metricsSchedule: "off" },
      { channel: "crm", accessScope: "read_only", metricsSchedule: "hourly" },
      { channel: "crm", accessScope: "read_only", metricsSchedule: "off", externalAccountId: "<script>" },
    ]) expect(await m.saveChannelOptions(bad)).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls).toEqual([]);
    st.result.set_channel_connection_options = { data: { external_account_hint: "" }, error: null };
    await m.saveChannelOptions({ channel: "crm", accessScope: "execute", externalAccountId: "  ", metricsSchedule: "daily" });
    expect(st.calls[0]).toEqual({ fn: "set_channel_connection_options", args: { p_channel: "crm", p_access_scope: "execute", p_external_account_id: null, p_metrics_schedule: "daily" } });
  });
  it("DB 검사 문구는 칸 이름을 떼고 보여 준다", async () => {
    st.result.set_channel_connection_options = { data: null, error: { code: "22023", message: "VALIDATION: access_scope: 유료 채널은 월 예산 상한과 1건 최대 집행액(월 이하)을 먼저 저장해야 실행을 허용할 수 있습니다" } };
    expect(await m.saveChannelOptions({ channel: "search_ad", accessScope: "execute", metricsSchedule: "off" })).toEqual({
      ok: false, code: "VALIDATION", message: "유료 채널은 월 예산 상한과 1건 최대 집행액(월 이하)을 먼저 저장해야 실행을 허용할 수 있습니다.",
    });
  });
});
