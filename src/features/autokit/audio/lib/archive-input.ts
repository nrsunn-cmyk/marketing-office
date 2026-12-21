import "server-only";
import { Type, type Schema } from "@google/genai";
import { MUSIC_SCHEMA, SPEECH_SCHEMA } from "./gemini";
import type { AudioArchiveInput } from "./archive-contract";
import type { AnalysisResult, SpeechAnalysisResult } from "./types";

export const ARCHIVE_BODY_LIMIT = 512 * 1024;
export const ARCHIVE_UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export class ArchiveInputError extends Error {
  constructor(message: string, readonly status: 400 | 413 = 400) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fitsDatabaseText(value: string) {
  return !value.includes("\u0000") && value.isWellFormed();
}

function invalidResult(): never {
  throw new ArchiveInputError("분석 결과 형식이 올바르지 않습니다.");
}

/** 분석 응답 스키마의 필드만 저장한다. 선택 필드는 모델이 생략할 수 있다. */
function readField(schema: Schema, value: unknown): unknown {
  switch (schema.type) {
    case Type.OBJECT: {
      if (!isRecord(value)) return invalidResult();
      const required = new Set(schema.required);
      return Object.fromEntries(Object.entries(schema.properties ?? {}).flatMap(([key, spec]) => {
        if (!Object.hasOwn(value, key) && !required.has(key)) return [];
        return [[key, readField(spec, value[key])]];
      }));
    }
    case Type.ARRAY:
      if (!Array.isArray(value) || !schema.items) return invalidResult();
      return value.map((entry) => readField(schema.items!, entry));
    case Type.STRING:
      return typeof value === "string" && fitsDatabaseText(value) ? value : invalidResult();
    case Type.INTEGER:
      return Number.isSafeInteger(value) ? value : invalidResult();
    case Type.NUMBER:
      return Number.isFinite(value) ? value : invalidResult();
    case Type.BOOLEAN:
      return typeof value === "boolean" ? value : invalidResult();
    default:
      return invalidResult();
  }
}

export function parseArchiveInput(value: unknown): AudioArchiveInput {
  if (!isRecord(value) || typeof value.title !== "string" || typeof value.requestId !== "string"
      || !ARCHIVE_UUID.test(value.requestId)) {
    throw new ArchiveInputError("파일 제목과 저장 요청 번호를 확인해 주세요.");
  }
  const title = value.title.trim();
  if (!title || Array.from(title).length > 250 || !fitsDatabaseText(title)) {
    throw new ArchiveInputError("파일 제목은 1~250자로 입력해 주세요.");
  }
  if (!isRecord(value.result)) return invalidResult();
  const { mode, data } = value.result;
  if (mode !== "music" && mode !== "speech") return invalidResult();
  const schema = mode === "music" ? MUSIC_SCHEMA : SPEECH_SCHEMA;
  const result = { mode, data: readField(schema, data) } as AnalysisResult;
  return { title, requestId: value.requestId, result };
}

/** 본문을 읽는 중에 실제 UTF-8 바이트 상한을 적용한다. */
export async function readArchiveInput(request: Request): Promise<AudioArchiveInput> {
  const oversized = () => new ArchiveInputError("분석 결과가 512KiB를 초과합니다.", 413);
  if (Number(request.headers.get("content-length")) > ARCHIVE_BODY_LIMIT) throw oversized();
  const reader = request.body?.getReader();
  if (!reader) throw new ArchiveInputError("저장할 분석 결과가 없습니다.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  let raw: unknown;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > ARCHIVE_BODY_LIMIT) {
        await reader.cancel().catch(() => undefined);
        throw oversized();
      }
      text += decoder.decode(value, { stream: true });
    }
    raw = JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof ArchiveInputError) throw error;
    throw new ArchiveInputError("요청 본문이 올바른 JSON이 아닙니다.");
  } finally {
    reader.releaseLock();
  }
  return parseArchiveInput(raw);
}

function speechMarkdown(data: SpeechAnalysisResult) {
  return [
    "# 회의록",
    data.technicalInfo.duration ? `재생 시간: ${data.technicalInfo.duration}` : "",
    "## 회의 요약",
    data.summary,
    "## 실행 과제",
    ...data.actionItems.map((item) => `- [ ] ${item.task ?? ""} (담당: ${item.assignee || "미정"}, 마감: ${item.dueDate || "미정"})`),
    "## 주요 안건 및 질문",
    ...data.keyQuestions.map((item) => `- ${item.question ?? ""} (${item.asker ?? ""}) — ${item.context ?? ""}`),
    "## 화자별 기여",
    ...data.speakerAnalysis.map((item) => `- ${item.name ?? ""} (${item.role ?? ""}): ${item.keyContribution ?? ""}`),
    "## 종합 통찰",
    data.overallInsights,
  ].filter(Boolean).join("\n\n");
}

function clip(text: string, size: number) {
  return Array.from(text).slice(0, size).join("");
}

export function summarizeArchive(result: AnalysisResult) {
  if (result.mode === "speech") {
    const { data } = result;
    return {
      duration: clip(data.technicalInfo.duration ?? "", 200),
      genre_or_lang: clip(data.technicalInfo.language ?? "", 200),
      bpm_or_meta: `실행 과제 ${data.actionItems.length}개`,
      summary: clip(data.summary, 4000),
      prompt_text: speechMarkdown(data),
    };
  }
  const { data } = result;
  return {
    duration: clip(data.technicalSpecs.duration, 200),
    genre_or_lang: clip(data.overview.genre, 200),
    bpm_or_meta: clip(`${data.rhythmAndTempo.bpm} BPM · ${data.harmonyAndKey.key}`, 200),
    summary: clip([data.overview.genre, data.overview.mood, data.overview.instruments].filter(Boolean).join(" · "), 4000),
    prompt_text: data.sunoAiPrompt,
  };
}
