import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { guardUploadedAudio } from "./uploaded-audio";

const file = { name: "files/abc", uri: "https://generativelanguage.googleapis.com/v1beta/files/abc" };
const request = vi.fn();
let page: EventTarget;

beforeEach(() => {
  page = new EventTarget();
  request.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("window", page);
  vi.stubGlobal("fetch", request);
});
afterEach(() => vi.unstubAllGlobals());

it("분석이 끝나기 전에 창을 떠나면 삭제를 한 번만 요청한다", () => {
  guardUploadedAudio(file);
  page.dispatchEvent(new Event("pagehide"));
  page.dispatchEvent(new Event("pagehide"));
  expect(request).toHaveBeenCalledTimes(1);
  const [url, init] = request.mock.calls[0];
  expect(url).toBe("/admin/autokit/audio/api/upload/discard");
  expect(init).toMatchObject({ method: "POST", keepalive: true });
  expect(JSON.parse(init.body)).toEqual({ fileName: file.name, fileUri: file.uri });
});

it("분석에 성공하면 창을 떠나도 요청하지 않는다", () => {
  guardUploadedAudio(file).release();
  page.dispatchEvent(new Event("pagehide"));
  expect(request).not.toHaveBeenCalled();
});

it("분석 실패 때 삭제 요청이 실패해도 오류를 밖으로 내지 않는다", async () => {
  request.mockRejectedValue(new Error("network"));
  expect(() => guardUploadedAudio(file).discard()).not.toThrow();
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(1);
});
