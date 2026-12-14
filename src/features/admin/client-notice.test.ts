import { beforeEach, expect, it, vi } from "vitest";

/** FLOW-C3: 고객 문자 미리보기·보내기 서버 함수(가짜 발송) */
const M = vi.hoisted(() => ({ rpc: vi.fn(), ready: vi.fn(), dispatch: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc: M.rpc }) }));
vi.mock("@/features/notifications/dispatch", () => ({ dispatchNotifications: M.dispatch }));
vi.mock("@/features/notifications/providers", async (o) => ({ ...(await o<object>()), channelReady: M.ready }));
const { previewClientNotice, sendClientNotice } = await import("./client-notice");
const ID = "11111111-1111-4111-8111-111111111111";
const base = { ref_code: "ND-261211-ABCDEF", phone_masked: "010-****-1234", block: null, last: null };
const reply = (o: { send?: object; last?: object | null; block?: string; active_accounts?: number }) =>
  M.rpc.mockImplementation(async (fn: string) => ({ data: fn === "admin_send_client_notice" ? (o.send ?? { ok: true, id: "x" }) : { ...base, block: o.block ?? null, last: o.last ?? null, active_accounts: o.active_accounts ?? 0 }, error: null }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://marketing-office-zeta.vercel.app/");
  M.ready.mockReturnValue(true);
});

it("미리보기: 문구는 90바이트 안, 키가 없거나 막히면 까닭을 알린다", async () => {
  reply({});
  const r = await previewClientNotice(ID);
  expect(r).toMatchObject({ ok: true, data: { blocked: null, blockCode: null, activeAccounts: 0, phoneMasked: "010-****-1234", text: "[나다움] ND-261211-ABCDEF 진행 소식이 있습니다. marketing-office-zeta.vercel.app/progress" } });
  if (r.ok) expect([...r.data.text].reduce((n, c) => n + (c.charCodeAt(0) > 127 ? 2 : 1), 0)).toBeLessThanOrEqual(90);
  M.ready.mockReturnValue(false);
  expect(await previewClientNotice(ID)).toMatchObject({ data: { blocked: expect.stringContaining("준비"), blockCode: "NOT_READY" } });
  reply({ block: "NO_CONSENT" });
  expect(await previewClientNotice(ID)).toMatchObject({ data: { blocked: expect.stringContaining("동의"), blockCode: "NO_CONSENT" } });
  reply({ block: "WITHDRAWN", active_accounts: 0 });
  expect(await previewClientNotice(ID)).toMatchObject({ data: { blocked: expect.stringContaining("이용을 종료"), blockCode: "WITHDRAWN", activeAccounts: 0 } });
  M.ready.mockReturnValue(true);
  reply({ active_accounts: 2 });
  expect(await previewClientNotice(ID)).toMatchObject({ data: { blocked: null, blockCode: null, activeAccounts: 2 } });
});

it("보내기: 준비가 안 됐거나 막히면 발송을 부르지 않는다", async () => {
  M.ready.mockReturnValue(false);
  expect(await sendClientNotice(ID)).toMatchObject({ ok: false, code: "VALIDATION" });
  expect(M.rpc).not.toHaveBeenCalled();
  M.ready.mockReturnValue(true);
  reply({ send: { ok: false, block: "TOO_SOON" } });
  expect(await sendClientNotice(ID)).toMatchObject({ ok: false, message: expect.stringContaining("30분") });
  M.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "FORBIDDEN" } });
  expect(await sendClientNotice(ID)).toMatchObject({ ok: false, code: "NOT_FOUND" });
  expect(await sendClientNotice("x")).toMatchObject({ ok: false, code: "NOT_FOUND" });
  expect(M.dispatch).not.toHaveBeenCalled();
});

it("보내기: 결과를 그대로 알린다(보냄, 확인 못함, 실패)", async () => {
  for (const [status, want] of [["sent", { ok: true, data: { sent: true } }], ["pending", { ok: true, data: { sent: false } }], ["failed", { ok: false, code: "ERROR" }]] as const) {
    reply({ last: { status, at: "2026-12-11T00:00:00Z" } });
    expect(await sendClientNotice(ID)).toMatchObject(want);
  }
  expect(M.dispatch).toHaveBeenCalledTimes(3);
});
