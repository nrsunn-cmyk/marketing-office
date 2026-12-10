import { beforeEach, describe, expect, it, vi } from "vitest";

/** IMAGE-ANALYSIS-CONSENT-01: 화면 확인 칸 값이 서버 함수로 그대로 넘어가는지(체크 = "yes" 일 때만 true) */
const calls = vi.hoisted(() => [] as Array<{ id: string; opts: Record<string, unknown> }>);
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("./server", () => ({
  analyzeImage: async (id: string, opts: Record<string, unknown>) => {
    calls.push({ id, opts });
    return opts.consent === true ? { ok: true, data: { runId: "r", reused: false, result: {} } } : { ok: false, code: "VALIDATION", message: "확인 필요" };
  },
}));
const { analyzeImageAction } = await import("./actions");
const ID = "11111111-1111-4111-8111-111111111111";
const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  calls.length = 0;
});

describe("analyzeImageAction 확인 칸", () => {
  it("consent=yes 면 true, 없거나 다른 값이면 false 로 넘기고 서버 거절 문구를 그대로 보인다", async () => {
    expect(await analyzeImageAction({}, form({ assetId: ID, choice: "anthropic:claude-sonnet-5-5", consent: "yes" }))).toMatchObject({ ok: true });
    expect(await analyzeImageAction({}, form({ assetId: ID }))).toEqual({ message: "확인 필요" });
    expect(await analyzeImageAction({}, form({ assetId: ID, consent: "on" }))).toEqual({ message: "확인 필요" });
    expect(await analyzeImageAction({}, form({ assetId: ID, consent: "true" }))).toEqual({ message: "확인 필요" });
    expect(calls.map((c) => c.opts.consent)).toEqual([true, false, false, false]);
    expect(calls[0].opts).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5" });
  });
});
