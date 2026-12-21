import { afterEach, expect, it, vi } from "vitest";
import { audioArchives } from "./archives-client";
import type { AnalysisResult } from "./types";

afterEach(() => vi.unstubAllGlobals());

it("반환된 분석 결과를 같은 요청 번호로 다시 저장하고 분석 API는 호출하지 않는다", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ error: "저장 실패", code: "WRITE_FAILED" }, { status: 500 }))
    .mockResolvedValueOnce(Response.json({ item: { id: "vault-id" }, duplicate: true }));
  vi.stubGlobal("fetch", fetchMock);
  const result = { mode: "music", data: { sunoAiPrompt: "부드러운 재즈" } } as AnalysisResult;
  const requestId = "00000000-1111-4222-8333-444444444444";
  await expect(audioArchives.save("샘플.wav", result, requestId)).rejects.toThrow("저장 실패");
  await expect(audioArchives.save("샘플.wav", result, requestId)).resolves.toMatchObject({ duplicate: true });
  for (const [url, options] of fetchMock.mock.calls) {
    expect(url).toBe("/admin/autokit/audio/api/archives");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({ title: "샘플.wav", result, requestId });
  }
});

it("변경된 목록 조건을 쿼리로 보내고 삭제의 빈 응답을 처리한다", async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ items: [], total: 0 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  const signal = new AbortController().signal;
  await audioArchives.list("speech", "회의 & 논의", 30, signal);
  const [path, options] = fetchMock.mock.calls[0];
  const params = new URL(path, "https://example.test").searchParams;
  expect(Object.fromEntries(params)).toEqual({ mode: "speech", q: "회의 & 논의", limit: "30", offset: "30" });
  expect(options.signal).toBe(signal);
  await expect(audioArchives.remove("vault-id")).resolves.toBeNull();
});
