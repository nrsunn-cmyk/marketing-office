import { randomUUID } from "node:crypto";
import { Type, type Schema } from "@google/genai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as list, POST } from "@/app/admin/autokit/audio/api/archives/route";
import { ARCHIVE_BODY_LIMIT, parseArchiveInput, readArchiveInput, summarizeArchive } from "./archive-input";
import { MUSIC_SCHEMA, SPEECH_SCHEMA } from "./gemini";

const { access, from } = vi.hoisted(() => ({ access: vi.fn(), from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/features/autokit/shared/access", () => ({ checkProgramAccessApi: access }));
vi.mock("@/features/autokit/shared/supabase", () => ({ createClient: async () => ({ from }) }));

function example(schema: Schema): unknown {
  switch (schema.type) {
    case Type.OBJECT:
      return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, shape]) => [key, example(shape)]));
    case Type.ARRAY:
      return [];
    case Type.BOOLEAN:
      return false;
    case Type.INTEGER:
    case Type.NUMBER:
      return 120;
    default:
      return "합성 문구";
  }
}

const result = { mode: "music", data: example(MUSIC_SCHEMA) };
const requestId = randomUUID();
const url = "http://localhost/admin/autokit/audio/api/archives";
const request = (title = "테스트 음원") =>
  new Request(url, { method: "POST", body: JSON.stringify({ title, requestId, result }) });

const row = {
  id: randomUUID(), title: "테스트 음원", mode: "music", duration: "",
  genre_or_lang: "", bpm_or_meta: "", summary: "", prompt_text: "합성 문구",
  created_at: "2026-12-22T00:00:00Z",
};

function mockSave(duplicate: boolean) {
  access.mockResolvedValue({ allowed: true, user: { id: "owner" } });
  const upsert = vi.fn().mockReturnValue({
    select: () => ({ maybeSingle: async () => ({ data: duplicate ? null : row, error: null }) }),
  });
  const reader = { eq: vi.fn(), maybeSingle: async () => ({ data: { ...row, result_json: result }, error: null }) };
  reader.eq.mockReturnValue(reader);
  from.mockReturnValue({ upsert, select: vi.fn().mockReturnValue(reader) });
  return upsert;
}

afterEach(() => vi.resetAllMocks());

describe("음악 보관함 입력과 저장 응답", () => {
  it("분석 스키마를 검증하고 원본 오디오·별도 키 같은 필드를 제외한다", () => {
    const value = parseArchiveInput({
      title: " 파일 ", requestId, audio: "제외",
      result: { ...result, data: { ...(result.data as object), audio: "제외" } },
    });
    expect(value.title).toBe("파일");
    expect(value.result.data).not.toHaveProperty("audio");
    expect(summarizeArchive(value.result).prompt_text).toBe("합성 문구");
    expect(() => parseArchiveInput({ title: "파일", requestId, result: { mode: "music", data: {} } })).toThrow(/분석 결과 형식/);

    const speech = parseArchiveInput({ title: "회의", requestId, result: { mode: "speech", data: example(SPEECH_SCHEMA) } });
    expect(summarizeArchive(speech.result).prompt_text).toContain("# 회의록");
  });

  it("Content-Length 없이 전송해도 한글의 실제 바이트 상한을 적용한다", async () => {
    const bytes = new TextEncoder().encode("가".repeat(Math.ceil(ARCHIVE_BODY_LIMIT / 3) + 1));
    const body = new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
    const req = new Request(url, { method: "POST", body, duplex: "half" } as RequestInit);
    await expect(readArchiveInput(req)).rejects.toHaveProperty("status", 413);
  });

  it("새 분석은 201이고 같은 요청의 재시도는 기존 항목을 200으로 반환한다", async () => {
    const upsert = mockSave(false);
    const saved = await POST(request());
    expect(saved.status).toBe(201);
    expect(await saved.json()).toMatchObject({ item: { id: row.id }, duplicate: false });
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "owner", request_id: requestId }), {
      onConflict: "user_id,request_id", ignoreDuplicates: true,
    });

    mockSave(true);
    const replay = await POST(request());
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ item: { id: row.id }, duplicate: true });
  });

  it("같은 요청 번호에 다른 제목이 오면 기존 기록을 덮어쓰지 않는다", async () => {
    mockSave(true);
    const res = await POST(request("다른 제목"));
    expect(res.status).toBe(409);
    expect(await res.json()).toHaveProperty("code", "REQUEST_CONFLICT");
  });

  it("관리자 접근 확인이 실패하면 DB를 조회하지 않는다", async () => {
    access.mockResolvedValue({ allowed: false, status: 404, error: "찾을 수 없습니다." });
    expect((await list(new Request(url))).status).toBe(404);
    expect((await POST(request())).status).toBe(404);
    expect(from).not.toHaveBeenCalled();
  });
});
