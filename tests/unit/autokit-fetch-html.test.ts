import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: dns.lookup, default: { lookup: dns.lookup } }));

import * as blog from "@/features/autokit/blog/utils/ai/collector";
import * as insta from "@/features/autokit/insta/lib/ai/collector";
import * as threads from "@/features/autokit/threads/lib/ai/collector";
import * as tistory from "@/features/autokit/tistory/utils/ai/collector";

const fetchMock = vi.fn();
const PAGE = "https://news.example.com/a";
const html = (body: string, init?: ResponseInit) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" }, ...init });

beforeEach(() => {
  dns.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  dns.lookup.mockReset();
});

describe.each([
  ["블로그", blog, "AutokitBlog"],
  ["인스타", insta, "AutokitInsta"],
  ["쓰레드", threads, "AIMaster-Threads"],
  ["티스토리", tistory, "Blog-Collector"],
])("AUTOKIT-FETCH-GUARD-01 %s 주소로 글 수집", (_name, collector, agent) => {
  it("공개 주소는 본문을 읽고 원래 프로그램 이름으로 요청한다", async () => {
    fetchMock.mockImplementation(async () => html(`<article>${"새 소식 ".repeat(40)}</article>`));
    expect(await collector.fetchUrlText(PAGE)).toContain("새 소식");
    expect(await collector.fetchHtmlForLinks(PAGE)).toContain("<article>");
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get("user-agent")).toContain(agent);
  });

  it.each(["http://169.254.169.254/latest/meta-data/", "http://127.0.0.1:3000/", "http://[::1]/", "http://localhost/", "file:///etc/passwd"])(
    "내부 주소 %s 는 요청하지 않는다",
    async (url) => {
      fetchMock.mockImplementation(async () => html("비밀"));
      await expect(collector.fetchUrlText(url)).rejects.toThrow();
      await expect(collector.fetchHtmlForLinks(url)).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("도메인이 사설 주소를 가리키면 요청하지 않는다", async () => {
    dns.lookup.mockResolvedValue([{ address: "10.0.0.5", family: 4 }]);
    fetchMock.mockImplementation(async () => html("비밀"));
    await expect(collector.fetchUrlText(PAGE)).rejects.toThrow("사설");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("공개 페이지가 내부 주소로 넘기면 따라가지 않는다", async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }));
    await expect(collector.fetchUrlText(PAGE)).rejects.toThrow("사설");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].redirect).toBe("manual");
  });

  it("3MB를 넘으면 크기를 알리지 않은 페이지도 중단한다", async () => {
    fetchMock.mockImplementation(async () => html("가".repeat(1024 * 1024 + 1)));
    await expect(collector.fetchUrlText(PAGE)).rejects.toThrow("3MB");
  });

  it("본문을 읽다가 시간이 지나도 한글로 알린다", async () => {
    const body = new ReadableStream({ pull: (c) => c.error(new DOMException("timed out", "TimeoutError")) });
    fetchMock.mockImplementation(async () => new Response(body));
    await expect(collector.fetchUrlText(PAGE)).rejects.toThrow("15초");
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});
