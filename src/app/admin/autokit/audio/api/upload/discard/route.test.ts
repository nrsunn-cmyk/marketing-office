import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startResumableUpload } from "@/features/autokit/audio/lib/geminiFiles";
import { POST } from "./route";

const { access, getKey } = vi.hoisted(() => ({ access: vi.fn(), getKey: vi.fn() }));
vi.mock("@/features/autokit/shared/access", () => ({ checkProgramAccessApi: access }));
vi.mock("@/features/autokit/shared/api-keys", () => ({ getUserApiKey: getKey }));

const google = vi.fn();
const api = "https://generativelanguage.googleapis.com";
const uri = `${api}/v1beta/files/abc-123`;

// 실제 올리기 시작 함수가 Google에 보내는 이름을 그대로 쓴다.
async function uploadedBy(userId: string) {
  google.mockResolvedValueOnce(new Response(null, { headers: { "x-goog-upload-url": `${api}/upload/session` } }));
  await startResumableUpload("test-key", { userId, displayName: "곡.mp3", mimeType: "audio/mpeg", size: 1, origin: "http://localhost" });
  const { name } = JSON.parse(google.mock.lastCall![1].body).file as { name: string };
  google.mockClear();
  return { fileName: name, fileUri: `${api}/v1beta/${name}` };
}
const post = (body: string) =>
  POST(new Request("http://localhost/admin/autokit/audio/api/upload/discard", { method: "POST", body }));

beforeEach(() => {
  vi.stubGlobal("fetch", google);
  access.mockResolvedValue({ allowed: true, user: { id: "owner" } });
  getKey.mockResolvedValue("test-key");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("올린 음원을 지우고, 이미 지워진 뒤 다시 불러도 204를 준다", async () => {
  const file = await uploadedBy("owner");
  expect(file.fileName).toMatch(/^files\/[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/);
  google.mockResolvedValueOnce(new Response("{}")).mockResolvedValueOnce(new Response("{}", { status: 404 }));
  expect((await post(JSON.stringify(file))).status).toBe(204);
  expect((await post(JSON.stringify(file))).status).toBe(204);
  expect(getKey).toHaveBeenCalledWith("owner", "gemini");
  expect(google).toHaveBeenCalledTimes(2);
  expect(google).toHaveBeenCalledWith(file.fileUri, { method: "DELETE", headers: { "x-goog-api-key": "test-key" }, signal: expect.any(AbortSignal) });
});

it("관리자가 아니면 키를 읽거나 Google을 부르지 않는다", async () => {
  const file = await uploadedBy("owner");
  access.mockResolvedValue({ allowed: false, error: "찾을 수 없습니다.", status: 404 });
  expect((await post(JSON.stringify(file))).status).toBe(404);
  expect(getKey).not.toHaveBeenCalled();
  expect(google).not.toHaveBeenCalled();
});

it("다른 관리자가 올린 음원은 403으로 거절하고 Google을 부르지 않는다", async () => {
  const other = await uploadedBy("other-admin");
  expect((await post(JSON.stringify(other))).status).toBe(403);
  expect(getKey).not.toHaveBeenCalled();
  expect(google).not.toHaveBeenCalled();
});

it.each([
  ["깨진 JSON", "{"],
  ["null", "null"],
  ["빈 값", "{}"],
  ["문자가 아닌 이름", JSON.stringify({ fileName: ["files/abc-123"], fileUri: uri })],
  ["경로 벗어남", JSON.stringify({ fileName: "files/../models/x", fileUri: uri })],
  ["다른 주소", JSON.stringify({ fileName: "files/abc-123", fileUri: "https://example.com/v1beta/files/abc-123" })],
])("잘못된 입력은 400으로 거절한다: %s", async (_name, body) => {
  expect((await post(body)).status).toBe(400);
  expect(google).not.toHaveBeenCalled();
});

it("키가 없으면 400, 키를 읽지 못하면 500을 준다", async () => {
  const file = await uploadedBy("owner");
  getKey.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("내부 오류"));
  expect((await post(JSON.stringify(file))).status).toBe(400);
  const failed = await post(JSON.stringify(file));
  expect(failed.status).toBe(500);
  expect(await failed.text()).not.toContain("내부 오류");
  expect(google).not.toHaveBeenCalled();
});
