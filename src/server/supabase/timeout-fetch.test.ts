import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
const { timeoutFetch } = await import("./server");

// 신호를 받으면 끊기고, 아니면 영원히 안 돌아오는 가짜 fetch(멈춘 저장소)
const hanging = ((_: unknown, init?: RequestInit) =>
  new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch;

describe("timeoutFetch", () => {
  it("시간이 넘으면 요청을 실제로 끊는다", async () => {
    await expect(timeoutFetch(30, hanging)("https://x")).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("부른 쪽 신호도 그대로 살린다", async () => {
    const c = new AbortController();
    const p = timeoutFetch(10_000, hanging)("https://x", { signal: c.signal });
    c.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });

  it("제때 끝나면 결과를 그대로 준다", async () => {
    const ok = (async () => new Response("ok")) as typeof fetch;
    expect(await (await timeoutFetch(1000, ok)("https://x")).text()).toBe("ok");
  });
});
