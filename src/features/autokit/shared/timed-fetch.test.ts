import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as copyRoute } from "@/app/admin/autokit/insta/api/cardnews/copy/route";
import { analyzeMusic, detectAudioType } from "@/features/autokit/audio/lib/gemini";
import { waitUntilActive } from "@/features/autokit/audio/lib/geminiFiles";
import * as blog from "@/features/autokit/blog/utils/ai/collector";
import { generateContentJson } from "@/features/autokit/blog/utils/ai/contentJson";
import { collect24HourNews } from "@/features/autokit/blog/utils/news/collector";
import { callLlm as imageLlm } from "@/features/autokit/image/lib/ai/llm";
import { callLlm as cardLlm } from "@/features/autokit/insta/cardnews/lib/ai/llm";
import * as insta from "@/features/autokit/insta/lib/ai/collector";
import * as instaGen from "@/features/autokit/insta/lib/ai/generator";
import * as meta from "@/features/autokit/insta/lib/instagram/client";
import * as threads from "@/features/autokit/threads/lib/ai/collector";
import { generatePostContent as threadsPost } from "@/features/autokit/threads/lib/ai/generator";
import * as threadsApi from "@/features/autokit/threads/lib/threads/client";
import * as tistory from "@/features/autokit/tistory/utils/ai/collector";
import { callGeminiWithVideos, callLLM } from "@/features/autokit/video/lib/ai/llm";
import { generateScriptAI } from "@/features/autokit/video/lib/ai/pipeline";
import { timedFetch } from "./timed-fetch";

vi.mock("server-only", () => ({}));
vi.mock("@/features/autokit/insta/cardnews/lib/apiGuard", () => ({
  authorize: async () => ({ ok: true, auth: { user: { id: "u" } } }),
  parseEngine: () => ({ ok: true, provider: "openai", model: "gpt-4o-mini", label: "OpenAI" }),
  requireOwnKey: async () => ({ ok: true, apiKey: "k" }),
}));

const realTimeout = AbortSignal.timeout.bind(AbortSignal);
let limits: number[] = [];
/** 답이 오지 않는 서버. 신호가 끊을 때만 끝난다 */
const silent = (_url: unknown, init?: RequestInit) =>
  new Promise<Response>((_ok, fail) => init?.signal?.addEventListener("abort", () => fail(init.signal!.reason)));

/** 200 머리글과 JSON 앞부분만 보내고 멈추는 서버 */
const half = async (_url: unknown, init?: RequestInit) =>
  new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"choices":'));
        init?.signal?.addEventListener("abort", () => c.error(init.signal!.reason));
      },
    }),
    { headers: { "content-type": "application/json", "set-cookie": "newsblur_sessionid=a" } },
  );

describe("응답하지 않는 외부 서비스", () => {
  beforeEach(() => {
    limits = [];
    // 정한 시간은 기록만 하고 실제로는 바로 끊어 시험을 빨리 끝낸다
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => (limits.push(ms), realTimeout(5)));
    vi.stubGlobal("fetch", vi.fn(silent));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const text = { rawText: "자료", maxItems: 1, apiKey: "k" };
  const llm = { provider: "openai" as const, model: "gpt-4o-mini", apiKey: "k", system: "s", user: "u" };
  const content = { apiKey: "k", model: "m", system: "s", user: "u" };
  const cases: [string, () => Promise<unknown>][] = [
    ...[blog, tistory, threads, insta].flatMap((m, i): [string, () => Promise<unknown>][] => {
      const name = ["블로그", "티스토리", "쓰레드", "인스타"][i];
      return [
        [`${name} NewsBlur 로그인`, () => m.newsblurLogin("a", "b")],
        [`${name} NewsBlur 구독 목록`, () => m.fetchNewsblurFeeds("c")],
        [`${name} NewsBlur 글 목록`, () => m.fetchNewsblurStories("c", "1")],
        [`${name} Perplexity`, () => m.searchPerplexityTrending("주제", "k")],
      ];
    }),
    ["블로그 글감 정리", () => blog.structureBlogCandidates(text)],
    ["티스토리 글감 정리", () => tistory.structureBlogCandidates(text)],
    ["쓰레드 글감 정리", () => threads.structureThreadsCandidates(text)],
    ["인스타 글감 정리", () => insta.structureInstaCandidates(text)],
    ["블로그 글 생성 Claude", () => generateContentJson({ ...content, provider: "anthropic" })],
    ["블로그 글 생성 Gemini", () => generateContentJson({ ...content, provider: "gemini" })],
    ["블로그 글 생성 OpenAI", () => generateContentJson({ ...content, provider: "openai" })],
    ["쓰레드 글 생성", () => threadsPost({ topic: "주제" }, "k")],
    ["인스타 글 생성", () => instaGen.generatePostContent({ topic: "주제" } as never, "k")],
    ["인스타 이미지 문구", () => instaGen.generateVisualPrompts("글", 3, "k")],
    ["인스타 코드 교환", () => meta.exchangeInstagramCode("c", "a", "s", "r")],
    ["인스타 장기 토큰", () => meta.exchangeForLongLivedToken("t", "s")],
    ["인스타 계정 조회", () => meta.getInstagramAccountInfo("t", "1")],
    ["페이스북 코드 교환", () => meta.exchangeFacebookCode("c", "a", "s", "r")],
    ["페이스북 장기 토큰", () => meta.exchangeForLongLivedFacebookToken("t", "a", "s")],
    ["페이스북 페이지 조회", () => meta.findInstagramBusinessAccounts("t")],
    ["쓰레드 코드 교환", () => threadsApi.exchangeCodeForToken("c", "a", "s", "r")],
    ["쓰레드 장기 토큰", () => threadsApi.exchangeForLongLivedToken("t", "s")],
    ["쓰레드 계정 조회", () => threadsApi.getThreadsUserProfile("t")],
    ["음원 파일 준비 확인", () => waitUntilActive("k", "files/a")],
    ["이미지 분석 AI", () => imageLlm(llm)],
    ["카드뉴스 AI", () => cardLlm(llm)],
    ["영상 기획 OpenAI", () => callLLM(llm, "s", "u")],
    ["영상 기획 Claude", () => callLLM({ ...llm, provider: "anthropic", model: "claude-haiku-5-5" }, "s", "u")],
    ["영상 직접 분석", () => callGeminiWithVideos({ ...llm, provider: "gemini" }, "s", "u", ["v"], 180_000)],
  ];

  it.each(cases)("%s: 기다림을 끝내고 한글로 안내한다", async (_name, run) => {
    await expect(run()).rejects.toThrow(/응답이 \d+초 안에 오지 않았습니다/);
    expect(Math.max(...limits)).toBeLessThanOrEqual(240_000); // 서버 실행 한도 300초 안
    expect(fetch).toHaveBeenCalledTimes(1); // 시간 초과는 자동으로 다시 보내지 않는다
  }, 2_000);

  // 로그인은 머리글의 쿠키만 읽으므로 본문을 기다리지 않는다
  it.each(cases.filter(([name]) => !name.includes("로그인")))("%s: 본문이 중간에 멈춰도 빈 결과로 넘기지 않는다", async (_name, run) => {
    vi.mocked(fetch).mockImplementation(half);
    await expect(run()).rejects.toThrow(/응답이 \d+초 안에 오지 않았습니다/);
    expect(fetch).toHaveBeenCalledTimes(1);
  }, 2_000);

  it("음원 분석(구글 SDK)은 본문이 멈춰도 끊고 안내한다", async () => {
    vi.mocked(fetch).mockImplementation(half);
    await expect(analyzeMusic("k", "uri", "audio/mp3", 20)).rejects.toThrow("Gemini 음원 분석 응답이");
  }, 2_000);

  it("음원 분석(구글 SDK)도 정한 시간에 끊고 안내한다", async () => {
    await expect(detectAudioType("k", "uri", "audio/mp3", 20)).rejects.toThrow("Gemini 음원 분석 응답이");
    await expect(analyzeMusic("k", "uri", "audio/mp3", 20)).rejects.toThrow("Gemini 음원 분석 응답이");
  }, 2_000);

  it("뉴스 검색이 멈추면 기사 없이 계속한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await collect24HourNews("주제")).articles).toEqual([]);
  }, 2_000);

  it("짧은 캡션 늘리기가 멈추면 원래 캡션을 쓴다", async () => {
    expect(await insta.expandCaptionIfShort("짧은 글", "제목", "k")).toBe("짧은 글");
  }, 2_000);

  const ai = (content: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });

  it("영상 기획 OpenAI의 정상 응답은 그대로 돌려준다", async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => ai({ a: 1 }));
    expect(await callLLM(llm, "s", "u")).toBe('{"a":1}');
  });

  it.each([["답이 없어도", silent], ["본문이 멈춰도", half]])("대본 다듬기에 %s 처음 대본을 쓰고, 두 번째 호출은 남은 시간만 기다린다", async (_name, stuck) => {
    vi.mocked(fetch).mockImplementation(stuck);
    vi.mocked(fetch).mockImplementationOnce(async () => ai({ scenes: [{ sceneNumber: 1, time: "0", narration: "첫 문장입니다. 둘째 문장입니다.", visual: "", caption: "", sfx: "" }] }));
    const clock = vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(200_000);
    const scenes = await generateScriptAI({ idea: {}, topicFeedback: "", visualStyle: null, scriptConfig: { durationSec: 30, tone: "", target: "" }, config: llm } as never);
    clock.mockRestore();
    expect(scenes[0].narration).toBe("첫 문장입니다. 둘째 문장입니다.");
    expect(limits).toEqual([240_000, 80_000]);
  }, 2_000);

  it.each([["답이 없어도", silent], ["본문이 멈춰도", half]])("카드뉴스 다시 쓰기에 %s 첫 문구를 돌려준다", async (_name, stuck) => {
    vi.mocked(fetch).mockImplementation(stuck);
    const line = "하나 둘 셋 넷 다섯 여섯 일곱 여덟 아홉 열 열하나 열둘";
    const analysis = { summary: "요약", angles: [{ id: "warning", hook: "훅" }] };
    const pages = Array.from({ length: 8 }, () => ({ headline: "제목", sub: line }));
    vi.mocked(fetch).mockImplementationOnce(async () => ai({ pages }));
    const res = await copyRoute(new Request("http://x", { method: "POST", body: JSON.stringify({ plan: { category: "일상", topic: "주제" }, remake: { analysis, angleId: "warning", sourceText: line } }) }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pages).toHaveLength(8);
    expect(body.copied.length).toBeGreaterThan(0); // 원문과 겹친 구절은 화면에서 계속 경고한다
    expect(fetch).toHaveBeenCalledTimes(2);
  }, 2_000);
});

describe("실제 서버로 확인", () => {
  let server: Server;
  let base = "";
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/ok") return void res.setHeader("set-cookie", "a=1").end('{"ok":true}');
      if (req.url === "/half") res.write('{"ok":'); // 머리글만 보내고 멈춘다
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("정상 응답은 본문과 머리글을 그대로 돌려준다", async () => {
    const res = await timedFetch("시험", `${base}/ok`, {}, 1_000);
    expect(res.headers.get("set-cookie")).toBe("a=1");
    expect(await res.json()).toEqual({ ok: true });
  });
  it.each(["/silent", "/half"])("%s: 답이 없거나 본문이 중간에 멈추면 끊는다", async (path) => {
    await expect(timedFetch("시험", base + path, {}, 200).then((r) => r.json())).rejects.toThrow("시험 응답이 0초 안에 오지 않았습니다");
  });
  it("연결 오류는 시간 초과로 바꾸지 않는다", async () => {
    await expect(timedFetch("시험", "http://127.0.0.1:1/", {}, 1_000)).rejects.toThrow("fetch failed");
  });
});
