import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AUTOKIT-IMG-IMPL-01 서버 흐름(가짜 호출기·가짜 fetch·흉내 DB). 실제 외부 호출은 하지 않는다.
 * DB 규칙(한도·서명·권한·공용 월 상한)은 tests/db/image-analysis.test.ts 가 맡는다.
 */
// 서명 + IHDR(13바이트) + IEND: 메타데이터 제거가 읽을 수 있는 최소 PNG 구조(부가 정보 없음 → 제거 뒤에도 같은 바이트)
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...new Array(13).fill(0), 1, 2, 3, 4, 0, 0, 0, 2, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 9, 9, 9, 9, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 5, 6, 7, 8]);
const ASSET = {
  id: "a1", kind: "file", display_name: "비밀 고객 사진.png", mime: "image/png", bytes: 1000, upload_status: "stored",
  deleted_at: null as string | null, purged_at: null as string | null, object_key: "k/a1/original", client_id: "c1",
};
const OK = {
  summary: "합성 설명", altText: "합성 대체", tags: ["합성"], colors: ["#112233"], mood: "차분함",
  brandCheck: [], channelFit: { blog: "본문", instagram: "피드", threads: "첨부" },
};
const st = vi.hoisted(() => ({
  rpc: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  reserve: { data: [{ run_id: "run-1", reused: false }], error: null } as { data: unknown; error: unknown },
  asset: null as unknown,
  prevResult: null as unknown,
  rules: "로고는 왼쪽 위" as string | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/features/assets/server", () => ({ ASSET_BUCKET: "source-assets" }));
vi.mock("@/server/auth/session", () => ({ requireWorkspace: async () => ({ workspace: { id: "w1", timezone: "Asia/Seoul" } }) }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      st.rpc.push({ fn, args });
      if (fn === "reserve_image_analysis_run") return st.reserve;
      return { data: null, error: null };
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const k of ["select", "eq", "order", "limit"]) chain[k] = () => chain;
      chain.maybeSingle = async () =>
        table === "source_assets" ? { data: structuredClone(st.asset), error: null } : { data: st.rules === null ? null : { brand_rules: st.rules }, error: null };
      chain.single = async () => ({ data: { result: st.prevResult }, error: null });
      return chain;
    },
    storage: { from: () => ({ download: async () => ({ data: null, error: { message: "시험에서는 fileReader 를 쓴다" } }) }) },
  }),
}));

const { analyzeImage, isImageAnalysisLive, listImageAnalysisChoices, openaiImageCaller, geminiImageCaller, anthropicImageCaller } = await import("./server");
const SIGN_KEY = "synthetic-signing-key-0123456789abcdef";
const hmac = (purpose: string, message: string) => createHmac("sha256", SIGN_KEY).update(`${purpose}|${message}`, "utf8").digest("hex");
const reader = async () => PNG;
const okCaller = vi.fn(async () => ({ kind: "ok" as const, output: OK, model: "claude-sonnet-5-5", inputTokens: 1500, outputTokens: 400 }));

beforeEach(() => {
  st.rpc = [];
  st.reserve = { data: [{ run_id: "run-1", reused: false }], error: null };
  st.asset = { ...ASSET };
  st.rules = "로고는 왼쪽 위";
  okCaller.mockClear();
  vi.stubEnv("BRIEF_COPY_SIGNING_KEY", SIGN_KEY);
  // 알 수 없는 주소로 나가면 바로 실패(실제 네트워크 차단)
  vi.stubGlobal("fetch", async (url: string) => {
    throw new Error(`시험 중 외부 호출 금지: ${url}`);
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("analyzeImage 흐름", () => {
  it("예약 → 호출 → 검사 → 성공 마감, 서명이 서버 키와 맞다", async () => {
    const r = await analyzeImage("a1", { consent: true, provider: "anthropic", model: "claude-sonnet-5-5" }, okCaller, reader);
    expect(r).toEqual({ ok: true, data: { runId: "run-1", reused: false, result: OK } });
    expect(okCaller).toHaveBeenCalledTimes(1);
    const call = okCaller.mock.calls[0] as unknown as [{ mime: string; base64: string; userText: string }];
    expect(call[0].mime).toBe("image/png");
    expect(call[0].base64).toBe(Buffer.from(PNG).toString("base64"));
    // 파일 이름·고객 id 는 외부로 보내지 않는다
    expect(JSON.stringify(call[0])).not.toMatch(/비밀 고객|c1/);
    expect(call[0].userText).toContain("로고는 왼쪽 위");
    const [rsv, fin] = st.rpc;
    expect(rsv.fn).toBe("reserve_image_analysis_run");
    expect(rsv.args.p_signature).toBe(hmac("img_reserve", ["a1", rsv.args.p_input_hash, "anthropic", "claude-sonnet-5-5", rsv.args.p_signed_at].join("|")));
    expect(fin.fn).toBe("finish_image_analysis_run");
    expect(fin.args.p_status).toBe("succeeded");
    // 비용: 1500 × 2 + 400 × 10 = 7000
    expect(fin.args.p_cost_usd_micro).toBe(7000);
    expect(fin.args.p_signature).toBe(hmac("img_finish", ["run-1", "succeeded", fin.args.p_result, "", "", 1500, 400, 7000].join("|")));
  });

  it("같은 이미지·모델·규칙이면 확인값이 같고, 규칙이나 모델이 바뀌면 다르다", async () => {
    await analyzeImage("a1", { consent: true, provider: "anthropic", model: "claude-sonnet-5-5" }, okCaller, reader);
    await analyzeImage("a1", { consent: true, provider: "anthropic", model: "claude-sonnet-5-5" }, okCaller, reader);
    await analyzeImage("a1", { consent: true, provider: "anthropic", model: "claude-haiku-5-5" }, okCaller, reader);
    st.rules = null;
    await analyzeImage("a1", { consent: true, provider: "anthropic", model: "claude-sonnet-5-5" }, okCaller, reader);
    const h = st.rpc.filter((x) => x.fn === "reserve_image_analysis_run").map((x) => x.args.p_input_hash);
    expect(h[0]).toBe(h[1]);
    expect(new Set(h).size).toBe(3);
    // O3(QA-IMG-ORIENT-02): 확인값에 프롬프트 판 2가 들어가, 방향 보존 전(판 1) 결과와 겹치지 않는다
    const { createHash } = await import("node:crypto");
    const { IMAGE_ANALYSIS_PROMPT_VERSION, imageAnalysisUserText } = await import("@/domain/image-analysis");
    expect(IMAGE_ANALYSIS_PROMPT_VERSION).toBe(2);
    const fileHash = createHash("sha256").update(PNG).digest("hex");
    const hashOf = (v: number) => createHash("sha256").update([fileHash, "anthropic", "claude-sonnet-5-5", v, imageAnalysisUserText("로고는 왼쪽 위")].join("|")).digest("hex");
    expect(h[0]).toBe(hashOf(2));
    expect(h[0]).not.toBe(hashOf(1));
  });

  it("개인정보·동의 확인이 없으면 예약·호출 전에 거절(시험 호출기를 주입해도 같음)", async () => {
    for (const consent of [undefined, false, "yes" as unknown as boolean, 1 as unknown as boolean]) {
      const r = await analyzeImage("a1", { provider: "anthropic", model: "claude-sonnet-5-5", consent }, okCaller, reader);
      expect(r).toEqual({ ok: false, code: "VALIDATION", message: "분석을 실행하려면 개인정보 미포함 또는 고객 동의 확인에 체크해 주세요." });
    }
    expect(okCaller).not.toHaveBeenCalled();
    expect(st.rpc).toHaveLength(0);
  });

  it("보내기 전에 사진 부가 정보(EXIF 위치)를 빼고, 빼지 못하는 파일은 예약·호출 전에 거절", async () => {
    const t = (x: string) => [...Buffer.from(x, "latin1")];
    const seg = (m: number, p: number[]) => [0xff, m, (p.length + 2) >> 8, (p.length + 2) & 0xff, ...p];
    const jpeg = Uint8Array.from([0xff, 0xd8, ...seg(0xe0, [...t("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]),...seg(0xe1, t("Exif\0\0GPS-SECRET")), ...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), 0x12, 0x34, 0xff, 0xd9]);
    st.asset = { ...ASSET, mime: "image/jpeg" };
    const r = await analyzeImage("a1", { consent: true, provider: "anthropic", model: "claude-sonnet-5-5" }, okCaller, async () => jpeg);
    expect(r.ok).toBe(true);
    const sent = Buffer.from((okCaller.mock.calls[0] as unknown as [{ base64: string }])[0].base64, "base64");
    expect(sent.includes(Buffer.from("GPS-SECRET"))).toBe(false);
    expect(sent.includes(Buffer.from("JFIF"))).toBe(true);
    okCaller.mockClear();
    st.rpc = [];
    const broken = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x7f, 0xff, 1, 2, 3]);
    expect(await analyzeImage("a1", { consent: true }, okCaller, async () => broken)).toMatchObject({ ok: false, code: "VALIDATION", message: expect.stringMatching(/사진 정보를 정리하지 못해/) });
    expect(okCaller).not.toHaveBeenCalled();
    expect(st.rpc).toHaveLength(0);
  });

  it("재사용이면 호출하지 않고 이전 결과", async () => {
    st.reserve = { data: [{ run_id: "run-0", reused: true }], error: null };
    st.prevResult = OK;
    const r = await analyzeImage("a1", { consent: true }, okCaller, reader);
    expect(r).toEqual({ ok: true, data: { runId: "run-0", reused: true, result: OK } });
    expect(okCaller).not.toHaveBeenCalled();
    expect(st.rpc.map((x) => x.fn)).toEqual(["reserve_image_analysis_run"]);
  });

  it("조건에 맞지 않는 자산은 예약·호출 없이 거절", async () => {
    for (const bad of [{ mime: "image/gif" }, { bytes: 6 * 1024 * 1024 }, { deleted_at: "2026-12-10" }, { upload_status: "pending" }, { kind: "text" }]) {
      st.asset = { ...ASSET, ...bad };
      const r = await analyzeImage("a1", { consent: true }, okCaller, reader);
      expect(r.ok).toBe(false);
    }
    st.asset = null;
    expect(await analyzeImage("a1", { consent: true }, okCaller, reader)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    st.asset = { ...ASSET };
    // 파일 내용이 PNG 가 아니면 거절
    expect(await analyzeImage("a1", { consent: true }, okCaller, async () => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toMatchObject({ ok: false, code: "VALIDATION" });
    // 실제 파일이 5MB 를 넘으면 거절(DB 의 bytes 와 다를 때)
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PNG);
    expect(await analyzeImage("a1", { consent: true }, okCaller, async () => big)).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(okCaller).not.toHaveBeenCalled();
    expect(st.rpc).toHaveLength(0);
  });

  it("키·서명 키가 없으면 기능 꺼짐(호출기 없이)", async () => {
    vi.stubEnv("BRIEF_COPY_SIGNING_KEY", "");
    expect(await analyzeImage("a1")).toMatchObject({ ok: false, message: expect.stringMatching(/아직 준비 중입니다/) });
    expect(st.rpc).toHaveLength(0);
  });

  it("운영 스위치: IMAGE_ANALYSIS_ENABLED=on 과 VERCEL_ENV=production 이 모두 있을 때만 켜짐", () => {
    expect(isImageAnalysisLive({})).toBe(false);
    expect(isImageAnalysisLive({ IMAGE_ANALYSIS_ENABLED: "on" })).toBe(false);
    expect(isImageAnalysisLive({ VERCEL_ENV: "production" })).toBe(false);
    expect(isImageAnalysisLive({ IMAGE_ANALYSIS_ENABLED: "on", VERCEL_ENV: "preview" })).toBe(false);
    expect(isImageAnalysisLive({ IMAGE_ANALYSIS_ENABLED: "on", VERCEL_ENV: "development" })).toBe(false);
    for (const v of ["true", "1", "ON", " on", "on ", "yes", ""]) expect(isImageAnalysisLive({ IMAGE_ANALYSIS_ENABLED: v, VERCEL_ENV: "production" }), v).toBe(false);
    expect(isImageAnalysisLive({ IMAGE_ANALYSIS_ENABLED: "on", VERCEL_ENV: "production" })).toBe(true);
    // 시험 실행 환경 자체는 꺼짐
    expect(isImageAnalysisLive()).toBe(false);
  });

  it("꺼져 있으면(기본·미리 보기 배포) 키가 모두 있어도 선택지 없음·거절, 외부 호출 0", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "synthetic-key");
    vi.stubEnv("OPENAI_API_KEY", "synthetic-key");
    vi.stubEnv("GEMINI_API_KEY", "synthetic-key");
    vi.stubEnv("IMAGE_ANALYSIS_ENABLED", "on");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(listImageAnalysisChoices()).toEqual([]);
    expect(await analyzeImage("a1", { consent: true, provider: "anthropic", model: "claude-sonnet-5-5" })).toMatchObject({ ok: false, message: expect.stringMatching(/아직 준비 중입니다/) });
    expect(st.rpc).toHaveLength(0);
  });

  it("운영 조건에서 켜지면 키 있는 공급자만 선택지, 실제 호출기는 가짜 fetch 로만 나가고 키는 요청 헤더에만", async () => {
    vi.stubEnv("IMAGE_ANALYSIS_ENABLED", "on");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("OPENAI_API_KEY", "synthetic-openai-key-xyz");
    expect(listImageAnalysisChoices().map((c) => c.provider)).toEqual(["openai"]);
    const calls: Array<{ url: string; auth: string | null; body: string }> = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith("https://api.openai.com/")) throw new Error(`허용하지 않은 주소: ${url}`);
      calls.push({ url: String(url), auth: new Headers(init?.headers).get("authorization"), body: String(init?.body) });
      return new Response(JSON.stringify({ status: "completed", usage: { input_tokens: 900, output_tokens: 200 }, output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(OK) }] }] }), { status: 200 });
    });
    const errSpy = vi.spyOn(console, "error");
    const r = await analyzeImage("a1", { consent: true, provider: "openai", model: "gpt-6.2-sol" }, undefined, reader);
    expect(r).toEqual({ ok: true, data: { runId: "run-1", reused: false, result: OK } });
    expect(calls).toHaveLength(1);
    expect(calls[0].auth).toBe("Bearer synthetic-openai-key-xyz");
    expect(calls[0].body).not.toContain("synthetic-openai-key-xyz");
    // 서버 기록(RPC 인자)·오류 로그에도 키가 없다
    expect(JSON.stringify(st.rpc)).not.toContain("synthetic-openai-key-xyz");
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("synthetic-openai-key-xyz");
    // 키 없는 공급자는 켜져 있어도 거절
    expect(await analyzeImage("a1", { consent: true, provider: "anthropic", model: "claude-sonnet-5-5" }, undefined, reader)).toMatchObject({ ok: false, code: "VALIDATION" });
    errSpy.mockRestore();
  });

  it("목록 밖 공급자·모델은 거절", async () => {
    expect(await analyzeImage("a1", { consent: true, provider: "x" }, okCaller, reader)).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await analyzeImage("a1", { consent: true, provider: "openai", model: "claude-sonnet-5-5" }, okCaller, reader)).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.rpc).toHaveLength(0);
  });

  it("DB 한도·상한 안내를 그대로 보여 준다", async () => {
    st.reserve = { data: null, error: { code: "P0001", message: "BUDGET_EXCEEDED: 이번 달 AI 비용 상한에 닿았습니다. 다음 달에 다시 쓸 수 있습니다" } };
    expect(await analyzeImage("a1", { consent: true }, okCaller, reader)).toEqual({ ok: false, code: "VALIDATION", message: "이번 달 AI 비용 상한에 닿았습니다. 다음 달에 다시 쓸 수 있습니다." });
    expect(okCaller).not.toHaveBeenCalled();
  });

  it("거절·실패·검사 탈락도 마감한다(사용량 모르는 실패는 추정치, 키 오류는 0)", async () => {
    const run = async (res: unknown) => {
      st.rpc = [];
      const r = await analyzeImage("a1", { consent: true, provider: "anthropic", model: "claude-sonnet-5-5" }, async () => res as never, reader);
      return { r, fin: st.rpc.find((x) => x.fn === "finish_image_analysis_run")!.args };
    };
    let x = await run({ kind: "refused", model: "claude-sonnet-5-5", inputTokens: 100, outputTokens: 0 });
    expect(x.fin).toMatchObject({ p_status: "refused", p_cost_usd_micro: 200 });
    x = await run({ kind: "error", code: "TIMEOUT" });
    expect(x.fin).toMatchObject({ p_status: "failed", p_error_code: "TIMEOUT", p_cost_usd_micro: 32000 });
    expect(x.r).toMatchObject({ ok: false, message: expect.stringMatching(/늦어/) });
    x = await run({ kind: "error", code: "AUTH" });
    expect(x.fin).toMatchObject({ p_status: "failed", p_cost_usd_micro: 0 });
    x = await run({ kind: "ok", output: { ...OK, colors: ["빨강"] }, model: "claude-sonnet-5-5", inputTokens: 10, outputTokens: 10 });
    expect(x.fin).toMatchObject({ p_status: "rejected", p_result: null });
    expect(JSON.parse(x.fin.p_problems as string).length).toBeGreaterThan(0);
  });
});

/** 알려진 공급자 주소만 가짜 응답, 그 밖은 실패 */
function fakeFetch(host: string, body: unknown, status = 200) {
  const calls: Array<{ url: string; body: Record<string, unknown>; headers: Record<string, string> }> = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url instanceof Request ? url.url : url);
    if (!u.startsWith(host)) throw new Error(`허용하지 않은 주소: ${u}`);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ url: u, body: JSON.parse(String(init?.body)), headers });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { f, calls };
}
const INPUT = { mime: "image/png" as const, base64: "QUJD", userText: "브랜드 규칙: 없음" };

describe("공급자 호출기(가짜 fetch)", () => {
  it("OpenAI: 이미지 data URL·JSON 형식 지정, 응답·거절·잘림 처리", async () => {
    const { f, calls } = fakeFetch("https://api.openai.com/", {
      status: "completed", usage: { input_tokens: 900, output_tokens: 200 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(OK) }] }],
    });
    expect(await openaiImageCaller("k", "gpt-6.2-sol", f)(INPUT)).toEqual({ kind: "ok", output: OK, model: "gpt-6.2-sol", inputTokens: 900, outputTokens: 200 });
    const b = calls[0].body as { input: Array<{ content: Array<Record<string, string>> }>; text: { format: { type: string } }; store: boolean };
    expect(b.input[0].content[0]).toEqual({ type: "input_image", image_url: "data:image/png;base64,QUJD" });
    expect(b.text.format.type).toBe("json_schema");
    expect(b.store).toBe(false);
    expect(calls[0].headers.authorization).toBe("Bearer k");
    const refused = fakeFetch("https://api.openai.com/", { output: [{ type: "message", content: [{ type: "refusal", refusal: "x" }] }] });
    expect((await openaiImageCaller("k", "gpt-6.2-sol", refused.f)(INPUT)).kind).toBe("refused");
    const cut = fakeFetch("https://api.openai.com/", { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } });
    expect(await openaiImageCaller("k", "gpt-6.2-sol", cut.f)(INPUT)).toMatchObject({ kind: "error", code: "MAX_TOKENS" });
    const auth = fakeFetch("https://api.openai.com/", {}, 401);
    expect(await openaiImageCaller("k", "gpt-6.2-sol", auth.f)(INPUT)).toEqual({ kind: "error", code: "AUTH" });
    const badJson = fakeFetch("https://api.openai.com/", { output: [{ type: "message", content: [{ type: "output_text", text: "{깨짐" }] }] });
    expect(await openaiImageCaller("k", "gpt-6.2-sol", badJson.f)(INPUT)).toMatchObject({ kind: "error", code: "BAD_JSON" });
  });

  it("Gemini: inlineData 로 이미지, 차단·안전 거절·잘림 처리", async () => {
    const { f, calls } = fakeFetch("https://generativelanguage.googleapis.com/", {
      usageMetadata: { promptTokenCount: 700, candidatesTokenCount: 150, thoughtsTokenCount: 50 },
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "생각", thought: true }, { text: JSON.stringify(OK) }] } }],
    });
    expect(await geminiImageCaller("k", "gemini-3.8-flash", f)(INPUT)).toEqual({ kind: "ok", output: OK, model: "gemini-3.8-flash", inputTokens: 700, outputTokens: 200 });
    const b = calls[0].body as { contents: Array<{ parts: Array<Record<string, unknown>> }>; generationConfig: Record<string, unknown> };
    expect(b.contents[0].parts[0]).toEqual({ inlineData: { mimeType: "image/png", data: "QUJD" } });
    expect(b.generationConfig.responseMimeType).toBe("application/json");
    expect(JSON.stringify(b.generationConfig.responseJsonSchema)).not.toContain("additionalProperties");
    expect(calls[0].headers["x-goog-api-key"]).toBe("k");
    const blocked = fakeFetch("https://generativelanguage.googleapis.com/", { promptFeedback: { blockReason: "SAFETY" } });
    expect((await geminiImageCaller("k", "gemini-3.8-flash", blocked.f)(INPUT)).kind).toBe("refused");
    const unsafe = fakeFetch("https://generativelanguage.googleapis.com/", { candidates: [{ finishReason: "IMAGE_SAFETY" }] });
    expect((await geminiImageCaller("k", "gemini-3.8-flash", unsafe.f)(INPUT)).kind).toBe("refused");
    const cut = fakeFetch("https://generativelanguage.googleapis.com/", { candidates: [{ finishReason: "MAX_TOKENS" }] });
    expect(await geminiImageCaller("k", "gemini-3.8-flash", cut.f)(INPUT)).toMatchObject({ kind: "error", code: "MAX_TOKENS" });
  });

  it("Anthropic: base64 이미지 블록·JSON 형식, 거절 처리", async () => {
    const msg = (stop: string, text: string) => ({
      id: "m", type: "message", role: "assistant", model: "claude-sonnet-5-5", stop_reason: stop, stop_sequence: null,
      content: [{ type: "text", text }], usage: { input_tokens: 800, output_tokens: 120 },
    });
    const { f, calls } = fakeFetch("https://api.anthropic.com/", msg("end_turn", JSON.stringify(OK)));
    expect(await anthropicImageCaller("k", "claude-sonnet-5-5", f)(INPUT)).toEqual({ kind: "ok", output: OK, model: "claude-sonnet-5-5", inputTokens: 800, outputTokens: 120 });
    const b = calls[0].body as { messages: Array<{ content: Array<Record<string, unknown>> }>; output_config: { format: { type: string } } };
    expect(b.messages[0].content[0]).toEqual({ type: "image", source: { type: "base64", media_type: "image/png", data: "QUJD" } });
    expect(b.output_config.format.type).toBe("json_schema");
    const refused = fakeFetch("https://api.anthropic.com/", msg("refusal", ""));
    expect((await anthropicImageCaller("k", "claude-sonnet-5-5", refused.f)(INPUT)).kind).toBe("refused");
  });
});
