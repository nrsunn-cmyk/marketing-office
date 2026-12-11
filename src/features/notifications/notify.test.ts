import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** ADM-A3 새 상담 알림: 문구(개인정보 없음)·채널 준비·솔라피 인증·발송 요청 모양·대기열 처리·주기 호출 주소(가짜 fetch, 실제 발송 없음) */
const st = vi.hoisted(() => ({ calls: [] as Array<[string, Record<string, unknown> | undefined]>, claim: [] as unknown[], error: null as null | { code?: string; message: string } }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      st.calls.push([fn, args]);
      if (fn === "notify_claim") return { data: st.error ? null : st.claim, error: st.error };
      return { data: null, error: null };
    },
  }),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));

const P = await import("./providers");
const { dispatchNotifications } = await import("./dispatch");
const { GET } = await import("@/app/api/notify/dispatch/route");

const FULL = {
  RESEND_API_KEY: "re_test", NOTIFY_EMAIL_FROM: "나다움 알림 <n@example.test>",
  SOLAPI_API_KEY: "k", SOLAPI_API_SECRET: "s", SOLAPI_SENDER: "0212345678",
  SOLAPI_KAKAO_PFID: "pf", SOLAPI_KAKAO_TEMPLATE_ID: "tpl", PUBLIC_INQUIRY_SIGNING_KEY: "a".repeat(64),
};
const item = { channel: "email" as const, recipient: "boss@example.test", refCode: "ND-261130-ABCDEF", summary: "로고 제작", receivedAt: "2026-11-30T03:05:00Z" };
type Req = { url: string; init: { method: string; headers: Record<string, string>; body: string } };
const fakeFetch = (ok = true, status = 200, body = "") => {
  const reqs: Req[] = [];
  const f = async (url: string, init: Req["init"]) => {
    reqs.push({ url, init });
    return { ok, status, text: async () => body };
  };
  return { f, reqs };
};
beforeEach(() => {
  st.calls = [];
  st.claim = [];
  st.error = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("채널 준비·문구", () => {
  it("채널마다 필요한 키가 모두 있어야 준비됨", () => {
    expect(P.readyChannels(FULL)).toEqual(["email", "sms", "kakao"]);
    expect(P.readyChannels({ ...FULL, SOLAPI_KAKAO_TEMPLATE_ID: " " })).toEqual(["email", "sms"]);
    expect(P.readyChannels({ RESEND_API_KEY: "x" })).toEqual([]);
  });
  it("문구에는 접수 번호·서비스·한국 시각·관리자 주소만", () => {
    const m = P.buildMessage(item, FULL);
    expect(m.subject).toBe("[나다움] 새 상담 1건 (ND-261130-ABCDEF)");
    expect(m.text).toContain("접수 시각: 2026-11-30 12:05");
    expect(m.sms).toBe("[나다움] 새 상담 ND-261130-ABCDEF (로고 제작). 관리자 화면에서 확인해 주세요.");
    expect(m.kakaoVariables).toEqual({ "#{접수번호}": "ND-261130-ABCDEF", "#{서비스}": "로고 제작", "#{접수시각}": "2026-11-30 12:05" });
    for (const v of Object.keys(m.kakaoVariables!)) expect(P.KAKAO_TEMPLATE_TEXT).toContain(v);
  });
  it("관리자 주소: NOTIFY_ADMIN_URL 이 먼저, 없거나 비면 앱 주소", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://site.example.test/");
    for (const kind of ["inquiry_new", "client_feedback"] as const) {
      const line = (url?: string) => /관리자 화면: (\S+)/.exec(P.buildMessage({ ...item, kind }, { ...FULL, NOTIFY_ADMIN_URL: url }).text)?.[1];
      expect(line()).toBe("https://site.example.test/admin/inquiries");
      expect(line(" ")).toBe("https://site.example.test/admin/inquiries");
      expect(line("https://other.example.test/x")).toBe("https://other.example.test/x");
    }
    vi.unstubAllEnvs();
  });
  it("고객 의견 묶음: 건수·접수번호만, 카카오는 서식이 없어 보내지 않는다", async () => {
    const fb = { ...item, kind: "client_feedback" as const, itemCount: 3, summary: "고객 의견" };
    const m = P.buildMessage(fb, FULL);
    expect(m.subject).toBe("[나다움] 고객 의견 3건 (ND-261130-ABCDEF)");
    expect(m.sms).toBe("[나다움] ND-261130-ABCDEF 고객 의견 3건. 관리자 화면에서 확인해 주세요.");
    expect(m.kakaoVariables).toBeNull();
    const { f, reqs } = fakeFetch();
    expect(await P.sendOne({ ...fb, channel: "kakao" }, { env: FULL, fetcher: f })).toMatch(/^NO_TEMPLATE/);
    expect(reqs).toHaveLength(0);
  });
  it("솔라피 인증: HMAC-SHA256(secret, date+salt)", () => {
    const h = P.solapiAuthHeader("key1", "sec1", "2026-11-30T00:00:00.000Z", "salt1");
    const sig = createHmac("sha256", "sec1").update("2026-11-30T00:00:00.000Zsalt1").digest("hex");
    expect(h).toBe(`HMAC-SHA256 apiKey=key1, date=2026-11-30T00:00:00.000Z, salt=salt1, signature=${sig}`);
  });
});

describe("한 건 보내기(가짜 fetch)", () => {
  it("메일: Resend 에 Bearer 키·받는 사람·제목·본문", async () => {
    const { f, reqs } = fakeFetch();
    expect(await P.sendOne(item, { env: FULL, fetcher: f })).toBeNull();
    expect(reqs[0]!.url).toBe("https://api.resend.com/emails");
    expect(reqs[0]!.init.headers.authorization).toBe("Bearer re_test");
    expect(JSON.parse(reqs[0]!.init.body)).toMatchObject({ from: FULL.NOTIFY_EMAIL_FROM, to: ["boss@example.test"], subject: expect.stringContaining("ND-261130-ABCDEF") });
  });
  it("문자·알림톡: 솔라피 v4 send, 알림톡은 pfId·templateId·변수", async () => {
    const { f, reqs } = fakeFetch();
    await P.sendOne({ ...item, channel: "sms", recipient: "01012345678" }, { env: FULL, fetcher: f });
    await P.sendOne({ ...item, channel: "kakao", recipient: "01012345678" }, { env: FULL, fetcher: f });
    expect(reqs.map((r) => r.url)).toEqual(["https://api.solapi.com/messages/v4/send", "https://api.solapi.com/messages/v4/send"]);
    expect(reqs[0]!.init.headers.authorization).toMatch(/^HMAC-SHA256 apiKey=k, date=/);
    expect(JSON.parse(reqs[0]!.init.body)).toEqual({ message: { to: "01012345678", from: "0212345678", text: expect.stringContaining("ND-261130-ABCDEF") } });
    expect(JSON.parse(reqs[1]!.init.body).message.kakaoOptions).toEqual({ pfId: "pf", templateId: "tpl", variables: expect.objectContaining({ "#{접수번호}": "ND-261130-ABCDEF" }) });
  });
  it("키 없음·업체 오류·연결 실패는 짧은 오류 문구(키 값 없음)", async () => {
    expect(await P.sendOne(item, { env: {}, fetcher: fakeFetch().f })).toMatch(/NOT_CONFIGURED/);
    const bad = await P.sendOne(item, { env: FULL, fetcher: fakeFetch(false, 401, "  invalid   api key ").f });
    expect(bad).toBe("Resend 401: invalid api key");
    expect(bad).not.toContain("re_test");
    const boom = await P.sendOne(item, {
      env: FULL,
      fetcher: async () => {
        throw new TypeError("x");
      },
    });
    expect(boom).toBe("연결 실패: TypeError");
  });
});

describe("대기열 처리", () => {
  it("서명 키·채널이 없으면 DB 를 부르지 않는다", async () => {
    expect(await dispatchNotifications({ env: { ...FULL, PUBLIC_INQUIRY_SIGNING_KEY: "" } })).toMatchObject({ skipped: "no_signing_key" });
    expect(await dispatchNotifications({ env: { PUBLIC_INQUIRY_SIGNING_KEY: "a".repeat(64) } })).toMatchObject({ skipped: "no_channel" });
    expect(st.calls).toEqual([]);
  });
  it("키 있는 채널만 서명해 가져가고, 한 건씩 보내 결과를 서명해 적는다", async () => {
    st.claim = [
      { id: "i1", channel: "email", recipient: "boss@example.test", ref_code: "ND-261130-ABCDEF", summary: "로고 제작", received_at: "2026-11-30T03:05:00Z" },
      { id: "i2", channel: "sms", recipient: "01012345678", ref_code: "ND-261130-ABCDEF", summary: "로고 제작", received_at: "2026-11-30T03:05:00Z" },
    ];
    const env = { ...FULL, SOLAPI_KAKAO_PFID: "" };
    let n = 0;
    const r = await dispatchNotifications({
      env,
      fetcher: async () => ({ ok: n++ === 0, status: n === 1 ? 200 : 500, text: async () => "boom" }),
    });
    expect(r).toEqual({ claimed: 2, sent: 1, failed: 1, channels: ["email", "sms"] });
    const [fn, args] = st.calls[0]!;
    expect(fn).toBe("notify_claim");
    expect(args).toMatchObject({ p_channels: ["email", "sms", "client_sms"], p_limit: 20 });
    const sig = createHmac("sha256", FULL.PUBLIC_INQUIRY_SIGNING_KEY).update(`notify_claim|${args!.p_signed_at}|${args!.p_nonce}|email,sms,client_sms|20`).digest("hex");
    expect(args!.p_signature).toBe(sig);
    expect(st.calls.slice(1).map(([f, a]) => [f, a!.p_id, a!.p_ok, a!.p_error])).toEqual([
      ["notify_report", "i1", true, null],
      ["notify_report", "i2", false, "Solapi 500: boom"],
    ]);
  });
  it("DB 오류면 보내지 않고 코드만 기록", async () => {
    st.error = { code: "42501", message: "BAD_SIGNATURE" };
    expect(await dispatchNotifications({ env: FULL })).toMatchObject({ claimed: 0, skipped: "db_error" });
  });
});

describe("주기 호출 주소 /api/notify/dispatch", () => {
  it("CRON_SECRET 이 없거나 머리글이 틀리면 404", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(new Request("http://x/api/notify/dispatch"))).status).toBe(404);
    vi.stubEnv("CRON_SECRET", "cron1");
    expect((await GET(new Request("http://x/api/notify/dispatch", { headers: { authorization: "Bearer nope" } }))).status).toBe(404);
    vi.unstubAllEnvs();
  });
  it("맞으면 처리 결과(개수만)", async () => {
    vi.stubEnv("CRON_SECRET", "cron1");
    vi.stubEnv("PUBLIC_INQUIRY_SIGNING_KEY", "");
    const res = await GET(new Request("http://x/api/notify/dispatch", { headers: { authorization: "Bearer cron1" } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ claimed: 0, skipped: "no_signing_key" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    vi.unstubAllEnvs();
  });
});

it("고객 문자(client_sms)는 고객용 문구로 번호에 보낸다", async () => {
  Object.assign(st, { calls: [], error: null, claim: [{ id: "c1", channel: "client_sms", recipient: "01012345678", ref_code: "ND-261211-ABCDEF", summary: "진행 소식", received_at: "2026-12-11T00:00:00Z", kind: "client_update", item_count: 1 }] });
  const bodies: string[] = [];
  const r = await dispatchNotifications({ env: { ...FULL, NEXT_PUBLIC_SITE_URL: "https://example.test" }, fetcher: async (_u, i) => (bodies.push(i.body), { ok: true, status: 200, text: async () => "" }) });
  expect(r).toMatchObject({ claimed: 1, sent: 1 });
  expect(JSON.parse(bodies[0]!).message).toEqual({ to: "01012345678", from: FULL.SOLAPI_SENDER, text: "[나다움] ND-261211-ABCDEF 진행 소식이 있습니다. example.test/progress" });
});
