import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: dns.lookup, default: { lookup: dns.lookup } }));

import * as blog from "@/features/autokit/blog/utils/ai/collector";
import * as insta from "@/features/autokit/insta/lib/ai/collector";
import * as threads from "@/features/autokit/threads/lib/ai/collector";
import { safeFetch as cardnewsFetch } from "@/features/autokit/insta/cardnews/lib/safeFetch";
import * as tistory from "@/features/autokit/tistory/utils/ai/collector";
import { safeFetch as tistoryFetch } from "@/features/autokit/tistory/utils/safeFetch";
import { safeFetch as wordpressFetch } from "@/features/autokit/wordpress/lib/safeFetch";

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

  it("주소 조회가 끝나지 않아도 시간 제한에서 멈춘다", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    dns.lookup.mockReturnValue(new Promise(() => {}));
    const result = expect(collector.fetchUrlText(PAGE)).rejects.toThrow("15초");
    limit.abort(new DOMException("timed out", "TimeoutError"));
    await result;
    expect(timeout).toHaveBeenCalledWith(15_000);
    expect(fetchMock).not.toHaveBeenCalled();
    timeout.mockRestore();
  });

  it("본문을 읽다가 시간이 지나도 한글로 알린다", async () => {
    const body = new ReadableStream({ pull: (c) => c.error(new DOMException("timed out", "TimeoutError")) });
    fetchMock.mockImplementation(async () => new Response(body));
    await expect(collector.fetchUrlText(PAGE)).rejects.toThrow("15초");
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});

describe.each([
  ["티스토리", tistoryFetch],
  ["워드프레스", wordpressFetch],
  ["카드뉴스", cardnewsFetch],
])("AUTOKIT-FETCH-GUARD-01 %s safeFetch 중단 신호", (_name, safeFetch) => {
  it("주소를 조회하는 중에 중단된다", async () => {
    const stop = new AbortController();
    dns.lookup.mockReturnValue(new Promise(() => {}));
    const result = expect(safeFetch(PAGE, { signal: stop.signal })).rejects.toThrow("그만");
    stop.abort(new Error("그만"));
    await result;
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("이동한 다음 주소를 조회하는 중에도 중단된다", async () => {
    const stop = new AbortController();
    dns.lookup.mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }]).mockImplementationOnce(() => {
      queueMicrotask(() => stop.abort(new Error("그만")));
      return new Promise(() => {});
    });
    fetchMock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: "https://other.example.com/" } }));
    await expect(safeFetch(PAGE, { signal: stop.signal })).rejects.toThrow("그만");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("이미 중단된 신호면 요청하지 않는다", async () => {
    await expect(safeFetch(PAGE, { signal: AbortSignal.abort(new Error("그만")) })).rejects.toThrow("그만");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
