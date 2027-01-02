import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { AIModelProvider } from "@/features/autokit/video/lib/ai/models";
import { isTimeout, timedFetch, timeoutMessage } from "@/features/autokit/shared/timed-fetch";

export interface LlmConfig {
  provider: AIModelProvider;
  apiKey: string;
  model: string;
}

/** 기본 대기 시간 4분: 서버 실행 한도 5분 안에서 오류 안내까지 마치기 위함 */
const LLM_TIMEOUT_MS = 240_000;

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

type GeminiPart = { text: string } | { fileData: { fileUri: string } };

async function geminiGenerate(config: LlmConfig, system: string, parts: GeminiPart[], timeoutMs: number): Promise<string> {
  const res = await timedFetch("Gemini", `${GEMINI_BASE}/${config.model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json" },
    }),
    cache: "no-store",
  }, timeoutMs);

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`Gemini 요청 실패 (${config.model}): ${body.error?.message ?? res.status}`);
  }
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
}

/** 텍스트만 보내고 JSON 문자열을 돌려받습니다. */
export async function callLLM(config: LlmConfig, system: string, user: string, timeoutMs = LLM_TIMEOUT_MS): Promise<string> {
  if (config.provider === "gemini") {
    return geminiGenerate(config, system, [{ text: user }], timeoutMs);
  }

  if (config.provider === "anthropic") {
    const anthropic = new Anthropic({ apiKey: config.apiKey });
    const res = await anthropic.messages.create({
      model: config.model,
      max_tokens: 8000,
      system,
      messages: [{ role: "user", content: user }],
    }, { signal: AbortSignal.timeout(timeoutMs) }).catch((e: unknown) => { // SDK 재시도까지 합친 전체 시간
      throw e instanceof Anthropic.APIUserAbortError || isTimeout(e) ? new Error(timeoutMessage("Claude", timeoutMs)) : e;
    });
    return res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  }

  const res = await timedFetch("OpenAI", "https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_object" },
    }),
    cache: "no-store",
  }, timeoutMs);
  const data = (await res.json().catch((e: unknown) => {
    if (res.ok && isTimeout(e)) throw e; // 본문이 멈춘 것을 빈 결과로 넘기지 않는다
    return {};
  })) as { error?: { message?: string }; choices?: { message?: { content?: string } }[] };
  if (!res.ok) throw new Error(`OpenAI 요청 실패 (${config.model}): ${data.error?.message ?? res.status}`);
  return data.choices?.[0]?.message?.content ?? "";
}

/** Gemini에 공개 YouTube 영상 주소를 직접 넘겨 영상 내용을 보고 분석하게 합니다. */
export async function callGeminiWithVideos(
  config: LlmConfig,
  system: string,
  user: string,
  videoIds: string[],
  timeoutMs: number,
): Promise<string> {
  const parts: GeminiPart[] = [
    ...videoIds.map((id) => ({ fileData: { fileUri: `https://www.youtube.com/watch?v=${id}` } })),
    { text: user },
  ];
  return geminiGenerate(config, system, parts, timeoutMs);
}

export function parseJsonSafe<T>(raw: string, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  const cleaned = raw
    .replace(/^\s*```(?:json)?/i, "")
    .replace(/```\s*$/, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const match = raw.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (match) {
      try {
        return JSON.parse(match[0]) as T;
      } catch {
        // fall through
      }
    }
    return fallback;
  }
}
