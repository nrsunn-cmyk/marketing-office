import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** POST85-INQUIRY-TIMEOUT-01: 진짜 Supabase 클라이언트 + 가짜 fetch. 저장소가 멈춰도 4초 안에 끊고 기본값으로 간다 */
const cookies = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies }));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
const { getPublicInquiryIntake, PUBLIC_INQUIRY_INTAKE_OPEN } = await import("./server");

const realTimeout = AbortSignal.timeout.bind(AbortSignal);
const row = { intake_enabled: false, paused_message: "휴무", fallback_phone: "02-000-0000", fallback_email: "a@b.co" };
const value = { enabled: false, pausedMessage: "휴무", fallbackPhone: "02-000-0000", fallbackEmail: "a@b.co" };
const reply = () => new Response(JSON.stringify([row]), { headers: { "content-type": "application/json" } });
const aborted = (init?: RequestInit) => new Promise<never>((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason)));
const net = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
let log: ReturnType<typeof vi.spyOn>;
let waits: number[];

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "secret-key");
  vi.stubGlobal("fetch", net);
  net.mockReset();
  cookies.mockReset();
  waits = [];
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    waits.push(ms);
    return realTimeout(ms / 40); // 4초 → 0.1초
  });
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("접수 상태 읽기의 시간 제한", () => {
  it("응답이 없으면 4초에 끊고 기본값, TIMEOUT 1줄(주소·키 없음), 다시 시도하지 않는다", async () => {
    net.mockImplementation((_, init) => aborted(init));
    expect(await getPublicInquiryIntake()).toEqual(PUBLIC_INQUIRY_INTAKE_OPEN);
    expect(waits).toEqual([4000]);
    expect(net).toHaveBeenCalledTimes(1);
    expect(log.mock.calls).toEqual([["[getPublicInquiryIntake]", "TIMEOUT"]]);
  });

  it("머리글만 오고 본문이 멈춰도 끊는다", async () => {
    net.mockImplementation(async (_, init) => new Response(new ReadableStream({ start: (c) => void aborted(init).catch((e) => c.error(e)) })));
    expect(await getPublicInquiryIntake()).toEqual(PUBLIC_INQUIRY_INTAKE_OPEN);
    expect(log.mock.calls).toEqual([["[getPublicInquiryIntake]", "TIMEOUT"]]);
  });

  it("느려도 제한 안이면 실제 값, 기록 없음", async () => {
    net.mockImplementation(async () => (await new Promise((r) => setTimeout(r, 30)), reply()));
    expect(await getPublicInquiryIntake()).toEqual(value);
    expect(log).not.toHaveBeenCalled();
  });

  it("끊긴 다음 요청은 다시 읽어 실제 값을 준다(실패를 붙들지 않는다)", async () => {
    net.mockImplementationOnce((_, init) => aborted(init)).mockImplementation(async () => reply());
    expect(await getPublicInquiryIntake()).toEqual(PUBLIC_INQUIRY_INTAKE_OPEN);
    expect(await getPublicInquiryIntake()).toEqual(value);
  });

  it("동시 요청은 서로 끊지 않는다", async () => {
    net.mockImplementationOnce((_, init) => aborted(init)).mockImplementation(async () => reply());
    expect(await Promise.all([getPublicInquiryIntake(), getPublicInquiryIntake()])).toEqual([PUBLIC_INQUIRY_INTAKE_OPEN, value]);
  });

  it("쿠키(로그인 세션)를 읽지 않고 접수 상태 주소만 한 번 부른다", async () => {
    net.mockImplementation(async () => reply());
    await getPublicInquiryIntake();
    expect(cookies).not.toHaveBeenCalled();
    expect(net.mock.calls.map(([u]) => String(u))).toEqual(["https://x.example/rest/v1/rpc/public_inquiry_intake_status"]);
  });
});
