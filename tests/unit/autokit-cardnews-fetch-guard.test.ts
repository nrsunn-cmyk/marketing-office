import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), callLlm: vi.fn(), getKey: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup, default: { lookup: mocks.lookup } }));
vi.mock("@/features/autokit/insta/cardnews/lib/apiGuard", () => ({
  authorize: async () => ({ ok: true, auth: { user: { id: "u1" } } }),
  parseEngine: () => ({ ok: true, provider: "gemini", model: "m", label: "Gemini" }),
  requireOwnKey: async () => ({ ok: true, apiKey: "k" }),
}));
vi.mock("@/features/autokit/insta/cardnews/lib/ai/llm", () => ({ callLlm: mocks.callLlm, LlmError: class extends Error {} }));
vi.mock("@/features/autokit/shared/supabase", () => ({ createClient: vi.fn() }));
vi.mock("@/features/autokit/insta/lib/instagram/memberAccount", () => ({ getInstaAccountForUser: vi.fn() }));
vi.mock("@/features/autokit/insta/cardnews/lib/apiKeys", () => ({ getUserApiKey: mocks.getKey }));

import { POST as analyze } from "@/app/admin/autokit/insta/api/cardnews/remake/analyze/route";
import { POST as collect } from "@/app/admin/autokit/insta/api/cardnews/remake/collect/route";
import { BlockedUrlError, safeFetch } from "@/features/autokit/insta/cardnews/lib/safeFetch";

const fetchMock = vi.fn();
const MB = 1024 * 1024;
const post = (body: unknown) => new Request("http://app.test/", { method: "POST", body: JSON.stringify(body) });

/** 1MB씩 내주는 100MB 응답. 몇 조각을 읽었고 중간에 끊었는지 센다. */
function hugeBody(first = "") {
  const seen = { pulled: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (seen.pulled >= 100) return c.close();
      const chunk = new Uint8Array(MB).fill(32);
      if (seen.pulled++ === 0) chunk.set(new TextEncoder().encode(first));
      c.enqueue(chunk);
    },
    cancel() { seen.cancelled = true; },
  });
  return { seen, stream };
}

beforeEach(() => {
  mocks.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  mocks.callLlm.mockResolvedValue("형식 아님");
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  mocks.lookup.mockReset();
  mocks.callLlm.mockReset();
  mocks.getKey.mockReset();
});

describe("CARDNEWS-FETCH-GUARD-01 카드뉴스 주소 검사", () => {
  it.each(["64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2001:db8::1", "2001::1", "fec0::1", "fd00::1", "::1"])("IPv6 특수 주소 %s 는 요청하지 않는다", async (address) => {
    mocks.lookup.mockResolvedValue([{ address, family: 6 }]);
    await expect(safeFetch("https://news.example.com/")).rejects.toBeInstanceOf(BlockedUrlError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("다른 출처로 이동하면 인증 헤더를 보내지 않는다", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://other.example.com/" } }))
      .mockResolvedValueOnce(new Response("ok"));
    await safeFetch("https://news.example.com/", { headers: { Authorization: "Bearer x" } });
    expect(new Headers(fetchMock.mock.calls[1][1].headers).has("authorization")).toBe(false);
  });
});

describe("CARDNEWS-FETCH-GUARD-01 기사 주소 분석", () => {
  const body = { category: "경제", url: "https://news.example.com/a" };

  it("큰 페이지는 앞부분만 읽고 끊은 뒤 그 본문으로 분석한다", async () => {
    const { seen, stream } = hugeBody(`<article><p>${"새 소식 ".repeat(60)}</p></article>`);
    fetchMock.mockResolvedValue(new Response(stream, { headers: { "content-type": "text/html" } }));
    await analyze(post(body));
    expect(mocks.callLlm.mock.calls[0][0].user).toContain("새 소식");
    expect(seen.cancelled).toBe(true);
    expect(seen.pulled).toBeLessThan(5);
  });

  it("조각 사이에서 잘린 한글도 깨지지 않는다", async () => {
    const bytes = new TextEncoder().encode(`<article><p>${"새 소식 ".repeat(60)}</p></article>`);
    const stream = new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close(); } });
    fetchMock.mockResolvedValue(new Response(stream, { headers: { "content-type": "text/html" } }));
    await analyze(post(body));
    expect(mocks.callLlm.mock.calls[0][0].user).toContain("새 소식");
    expect(mocks.callLlm.mock.calls[0][0].user).not.toContain("\uFFFD");
  });

  it.each([
    ["오류 응답", { status: 404, headers: { "content-type": "text/html" } }],
    ["기사가 아닌 파일", { headers: { "content-type": "application/zip" } }],
  ])("%s 는 본문을 받지 않고 끊는다", async (_name, init) => {
    const { seen, stream } = hugeBody();
    fetchMock.mockResolvedValue(new Response(stream, init));
    expect((await analyze(post(body))).status).toBe(400);
    expect(seen.cancelled).toBe(true);
  });

  it("내부 주소는 요청하지 않고 이유를 알린다", async () => {
    const res = await analyze(post({ ...body, url: "http://169.254.169.254/" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("사설");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("CARDNEWS-FETCH-GUARD-01 릴스 영상 받기", () => {
  it.each([
    ["100MB 초과를 미리 알린 응답", { headers: { "content-length": String(101 * MB) } }],
    ["오류 응답", { status: 403 }],
  ])("%s 는 본문을 받지 않고 끊는다", async (_name, init) => {
    mocks.getKey.mockResolvedValue("k");
    const { seen, stream } = hugeBody();
    fetchMock.mockResolvedValue(new Response(stream, init));
    expect((await collect(post({ action: "reel_video", videoUrl: "https://scontent.cdninstagram.com/a.mp4" }))).status).toBe(502);
    expect(seen.cancelled).toBe(true);
  });
});

describe("CARDNEWS-FETCH-GUARD-01 게시물 그림 받기", () => {
  const body = { action: "images", urls: ["https://scontent.cdninstagram.com/a.jpg"] };

  it("15MB를 넘으면 다 받지 않고 끊는다", async () => {
    const { seen, stream } = hugeBody();
    fetchMock.mockResolvedValue(new Response(stream));
    expect((await collect(post(body))).status).toBe(502);
    expect(seen.cancelled).toBe(true);
    expect(seen.pulled).toBeLessThan(20);
  });

  it.each([
    ["15MB 초과를 미리 알린 응답", { headers: { "content-length": String(16 * MB) } }],
    ["오류 응답", { status: 403 }],
  ])("%s 는 본문을 받지 않고 끊는다", async (_name, init) => {
    const { seen, stream } = hugeBody();
    fetchMock.mockResolvedValue(new Response(stream, init));
    expect((await collect(post(body))).status).toBe(502);
    expect(seen.cancelled).toBe(true);
  });

  it("정상 그림은 JPEG로 돌려준다", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#f00" } }).png().toBuffer();
    fetchMock.mockResolvedValue(new Response(new Uint8Array(png)));
    const res = await collect(post(body));
    expect(res.status).toBe(200);
    expect((await res.json()).images[0].mimeType).toBe("image/jpeg");
  });
});
