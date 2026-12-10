import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** POST85-ERROR-SUPPRESS-01: 홈의 접수 상태 읽기 — 미리 그리기 거짓 경보 0, 진짜 장애는 안전한 분류 1줄, 화면 값은 그대로 */
const st = vi.hoisted(() => ({ connection: async (): Promise<void> => {}, clients: 0, result: {} as Record<string, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", () => ({ after: () => {}, connection: () => st.connection() }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => {
    st.clients += 1;
    return { rpc: async () => st.result };
  },
}));
const { getPublicInquiryIntake, dbErrorKind, PUBLIC_INQUIRY_INTAKE_OPEN } = await import("./server");

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  Object.assign(st, { connection: async () => {}, clients: 0, result: {} });
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => log.mockRestore());
const row = (over: object) => ({ data: [{ intake_enabled: true, paused_message: null, fallback_phone: "02-000-0000", fallback_email: null, ...over }], error: null, status: 200 });

describe("접수 상태 읽기", () => {
  it("미리 그리기(요청이 없는 때)에는 저장소 클라이언트를 만들지 않고 기록도 없다", async () => {
    let abort: (e: Error) => void = () => {};
    st.connection = () => new Promise<void>((_, reject) => { abort = reject; });
    const p = getPublicInquiryIntake();
    await new Promise((r) => setTimeout(r, 20));
    expect(st.clients).toBe(0);
    abort(new Error("prerender complete"));
    await expect(p).rejects.toThrow("prerender complete"); // React 가 받을 신호를 삼키지 않는다
    expect(st.clients).toBe(0);
    expect(log).not.toHaveBeenCalled();
  });

  it("정상·접수 꺼짐: 값 그대로, 기록 없음", async () => {
    st.result = row({});
    expect(await getPublicInquiryIntake()).toEqual({ enabled: true, pausedMessage: null, fallbackPhone: "02-000-0000", fallbackEmail: null });
    st.result = row({ intake_enabled: false, paused_message: "휴무", fallback_email: "a@b.co" });
    expect(await getPublicInquiryIntake()).toEqual({ enabled: false, pausedMessage: "휴무", fallbackPhone: "02-000-0000", fallbackEmail: "a@b.co" });
    expect(log).not.toHaveBeenCalled();
  });

  it("진짜 장애: 켜짐 기본값, 분류 1줄만 남고 오류 원문은 남지 않는다", async () => {
    const secret = "TypeError: fetch failed https://x.example/?key=secret a@b.co";
    st.result = { data: null, error: { code: "", message: secret, details: secret }, status: 0 };
    expect(await getPublicInquiryIntake()).toEqual(PUBLIC_INQUIRY_INTAKE_OPEN);
    expect(log.mock.calls).toEqual([["[getPublicInquiryIntake]", "NETWORK"]]);
  });

  it.each([
    [{ code: "42501", message: "m" }, 403, "42501"],
    [{ code: "PGRST202", message: "m" }, 404, "PGRST202"],
    [{ code: "", message: "AbortError: x" }, 0, "TIMEOUT"],
    [{ code: "", message: "TimeoutError: x" }, 0, "TIMEOUT"],
    [{ code: "", message: "TypeError: fetch failed" }, 0, "NETWORK"],
    [{ message: "<html>bad</html>" }, 502, "HTTP_502"],
    [{ code: "a@b.co secret", message: "m" }, 500, "HTTP_500"],
    [{ code: "", message: "m" }, undefined, "UNKNOWN"],
    [{}, 200, "UNKNOWN"],
  ])("분류 %j %s → %s", (error, status, kind) => {
    expect(dbErrorKind(error, status)).toBe(kind);
  });
});
