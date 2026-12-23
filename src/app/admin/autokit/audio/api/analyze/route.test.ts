import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startResumableUpload } from "@/features/autokit/audio/lib/geminiFiles";
import { POST } from "./route";

const { access, getKey, analyzeMusic } = vi.hoisted(() => ({ access: vi.fn(), getKey: vi.fn(), analyzeMusic: vi.fn() }));
vi.mock("@/features/autokit/shared/access", () => ({ checkProgramAccessApi: access }));
vi.mock("@/features/autokit/shared/api-keys", () => ({ getUserApiKey: getKey }));
vi.mock("@/features/autokit/audio/lib/gemini", () => ({ analyzeMusic, analyzeSpeech: vi.fn(), detectAudioType: vi.fn() }));

const google = vi.fn();
const api = "https://generativelanguage.googleapis.com";
const analyze = (fileName: string) =>
  POST(new NextRequest("http://localhost/admin/autokit/audio/api/analyze", {
    method: "POST",
    body: JSON.stringify({ fileName, fileUri: `${api}/v1beta/${fileName}`, mimeType: "audio/mpeg", mode: "music" }),
  }));

// 실제 올리기 시작 함수가 Google에 보내는 이름을 그대로 쓴다.
async function uploadedBy(userId: string): Promise<string> {
  google.mockResolvedValueOnce(new Response(null, { headers: { "x-goog-upload-url": `${api}/upload/session` } }));
  await startResumableUpload("test-key", { userId, displayName: "곡.mp3", mimeType: "audio/mpeg", size: 1, origin: "http://localhost" });
  const { name } = JSON.parse(google.mock.lastCall![1].body).file;
  google.mockClear();
  return name;
}

beforeEach(() => {
  vi.stubGlobal("fetch", google);
  google.mockImplementation(async () => Response.json({ state: "ACTIVE" }));
  access.mockResolvedValue({ allowed: true, user: { id: "owner" } });
  getKey.mockResolvedValue("test-key");
  analyzeMusic.mockResolvedValue({ title: "합성 결과" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each([
  ["본인이 올린 음원", () => uploadedBy("owner")],
  ["표시를 넣기 전에 올린 음원", async () => "files/mehozpxf877d"],
])("%s은 분석한 뒤 지운다", async (_name, upload) => {
  const name = await upload();
  const res = await analyze(name);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ success: true, mode: "music", data: { title: "합성 결과" } });
  expect(google.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
    [`${api}/v1beta/${name}`, undefined],
    [`${api}/v1beta/${name}`, "DELETE"],
  ]);
});

it("다른 관리자가 올린 음원은 403으로 거절하고 Google을 부르거나 지우지 않는다", async () => {
  const res = await analyze(await uploadedBy("other-admin"));
  expect(res.status).toBe(403);
  expect(google).not.toHaveBeenCalled();
  expect(analyzeMusic).not.toHaveBeenCalled();
});
