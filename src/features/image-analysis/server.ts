import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { contentMatches } from "@/domain/assets/file-check";
import { stripImageMetadata } from "@/domain/image-analysis/strip-metadata";
import { estimateCostUsdMicro } from "@/domain/brief/ai-copy";
import { BRIEF_COPY_PROVIDERS, defaultBriefCopyModel, findBriefCopyModel, type BriefCopyProvider } from "@/domain/brief/ai-models";
import {
  IMAGE_ANALYSIS_CONSENT_REQUIRED,
  IMAGE_ANALYSIS_LIMITS,
  IMAGE_ANALYSIS_OUTPUT_SCHEMA,
  IMAGE_ANALYSIS_PROMPT_VERSION,
  IMAGE_ANALYSIS_SYSTEM,
  checkImageAnalysis,
  imageAnalysisBlockReason,
  imageAnalysisUserText,
  type ImageAnalysisMime,
  type ImageAnalysisResult,
} from "@/domain/image-analysis";
import {
  GEMINI_REFUSAL,
  GEMINI_THINKING_LOW,
  TIMEOUT_MS,
  anthropicErrorCode,
  enabledBriefCopyProviders,
  keyOf,
  listBriefCopyChoices,
  num,
  parseJsonOutput,
  postJson,
  signForDb,
  stripAdditional,
  type BriefCopyCallResult,
  type BriefCopyChoice,
  type BriefCopyUsage,
} from "@/features/brief/ai-copy";
import { ASSET_BUCKET } from "@/features/assets/server";
import { requireWorkspace } from "@/server/auth/session";
import { fail, fromDbError, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * AUTOKIT-IMG-IMPL-01: 자료실 이미지 AI 분석 1단계(설계 Plan/Claude-Analysis-20261210/AUTOKIT-IMG-DESIGN-01.md).
 * - 공급자·모델·키·서명 키는 브리프 AI 문구와 같다(새 설정 없음). 서명 용도만 img_reserve·img_finish.
 * - 외부로 보내는 것: 이미지 바이트와 자산 고객의 최신 프로필 브랜드 규칙 글. 파일 이름·고객·프로젝트 이름은 보내지 않는다.
 * - 순서: 자산 읽기(RLS) → 조건 검사(맞지 않으면 예약·호출 없이 거절) → 파일 읽기·형식 대조 → 예약 RPC(한도·재사용·공용 월 상한) → 호출 → 결과 검사 → 마감 RPC.
 */

export const IMAGE_ANALYSIS_DISABLED_MESSAGE = "이미지 설명 분석 기능은 아직 준비 중입니다. 준비가 끝나면 이 화면에서 바로 쓰실 수 있습니다.";

/** 운영 사용 스위치 환경 변수(서버 전용, NEXT_PUBLIC_ 아님 → 브라우저 번들에 들어가지 않는다) */
export const IMAGE_ANALYSIS_ENABLED_ENV = "IMAGE_ANALYSIS_ENABLED";

/**
 * IMAGE-ANALYSIS-LIVE-PREP-01: 운영에서만 켠다. 두 조건이 모두 맞아야 true.
 *  1) IMAGE_ANALYSIS_ENABLED 가 정확히 "on"(true·1·ON 등은 꺼짐 — 실수로 켜지지 않게)
 *  2) VERCEL_ENV 가 "production"(Vercel 운영 배포에만 붙는 값). 개발·시험·미리 보기 배포는 늘 꺼짐
 * 꺼져 있으면 서버 키가 있어도 화면에 선택지가 없고 서버도 거절한다(외부 호출 0). 시험은 호출기를 주입하거나 env 를 흉내 낸다.
 */
export function isImageAnalysisLive(env: Partial<Record<string, string | undefined>> = process.env): boolean {
  return env[IMAGE_ANALYSIS_ENABLED_ENV] === "on" && env.VERCEL_ENV === "production";
}

/** 화면용 선택지: 운영 스위치가 꺼져 있으면 빈 배열 → 화면은 꺼진 안내만 보인다 */
export function listImageAnalysisChoices(): BriefCopyChoice[] {
  return isImageAnalysisLive() ? listBriefCopyChoices() : [];
}

export interface ImageCallInput {
  mime: ImageAnalysisMime;
  base64: string;
  userText: string;
}
export type ImageAnalysisCaller = (input: ImageCallInput) => Promise<BriefCopyCallResult>;

const MAX_OUTPUT_TOKENS = 4000;

// ───────────────────────── 호출기(공급자별, 이미지 포함) ─────────────────────────
export function anthropicImageCaller(apiKey: string, model: string, fetchImpl?: typeof fetch): ImageAnalysisCaller {
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 1, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  return async ({ mime, base64, userText }) => {
    try {
      const res = await client.beta.messages.create({
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        output_config: { effort: "low", format: { type: "json_schema", schema: IMAGE_ANALYSIS_OUTPUT_SCHEMA as unknown as Record<string, unknown> } },
        system: IMAGE_ANALYSIS_SYSTEM,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mime, data: base64 } },
              { type: "text", text: userText },
            ],
          },
        ],
      });
      const u = res.usage;
      const usage: BriefCopyUsage = {
        model: res.model,
        inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
        outputTokens: u.output_tokens ?? 0,
      };
      if (res.stop_reason === "refusal") return { kind: "refused", ...usage };
      if (res.stop_reason === "max_tokens") return { kind: "error", code: "MAX_TOKENS", ...usage };
      return parseJsonOutput(res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(""), usage);
    } catch (e) {
      const code = anthropicErrorCode(e);
      console.error("[imageAnalysis.anthropic]", code);
      return { kind: "error", code };
    }
  };
}

export function openaiImageCaller(apiKey: string, model: string, fetchImpl: typeof fetch = fetch): ImageAnalysisCaller {
  return async ({ mime, base64, userText }) => {
    const r = await postJson(fetchImpl, "https://api.openai.com/v1/responses", { authorization: `Bearer ${apiKey}` }, {
      model,
      instructions: IMAGE_ANALYSIS_SYSTEM,
      input: [
        {
          role: "user",
          content: [
            { type: "input_image", image_url: `data:${mime};base64,${base64}` },
            { type: "input_text", text: userText },
          ],
        },
      ],
      reasoning: { effort: "low" },
      max_output_tokens: MAX_OUTPUT_TOKENS,
      store: false,
      text: { format: { type: "json_schema", name: "image_analysis", schema: IMAGE_ANALYSIS_OUTPUT_SCHEMA, strict: true } },
    });
    if (!r.ok) {
      console.error("[imageAnalysis.openai]", r.code);
      return { kind: "error", code: r.code };
    }
    const j = r.json;
    const u = (j.usage ?? {}) as Record<string, unknown>;
    const usage: BriefCopyUsage = { model, inputTokens: num(u.input_tokens), outputTokens: num(u.output_tokens) };
    const parts = ((j.output ?? []) as Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>)
      .filter((o) => o.type === "message")
      .flatMap((o) => o.content ?? []);
    if (parts.some((p) => p.type === "refusal")) return { kind: "refused", ...usage };
    if (j.status === "incomplete") {
      const reason = (j.incomplete_details as { reason?: string } | undefined)?.reason;
      if (reason === "content_filter") return { kind: "refused", ...usage };
      return { kind: "error", code: reason === "max_output_tokens" ? "MAX_TOKENS" : "INCOMPLETE", ...usage };
    }
    return parseJsonOutput(parts.filter((p) => p.type === "output_text").map((p) => p.text ?? "").join(""), usage);
  };
}

export function geminiImageCaller(apiKey: string, model: string, fetchImpl: typeof fetch = fetch): ImageAnalysisCaller {
  return async ({ mime, base64, userText }) => {
    const r = await postJson(
      fetchImpl,
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { "x-goog-api-key": apiKey },
      {
        systemInstruction: { parts: [{ text: IMAGE_ANALYSIS_SYSTEM }] },
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: mime, data: base64 } }, { text: userText }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: stripAdditional(IMAGE_ANALYSIS_OUTPUT_SCHEMA),
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          ...(GEMINI_THINKING_LOW.has(model) ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
        },
      },
    );
    if (!r.ok) {
      console.error("[imageAnalysis.gemini]", r.code);
      return { kind: "error", code: r.code };
    }
    const j = r.json;
    const m = (j.usageMetadata ?? {}) as Record<string, unknown>;
    const usage: BriefCopyUsage = { model, inputTokens: num(m.promptTokenCount), outputTokens: num(m.candidatesTokenCount) + num(m.thoughtsTokenCount) };
    if ((j.promptFeedback as { blockReason?: string } | undefined)?.blockReason) return { kind: "refused", ...usage };
    const cand = ((j.candidates ?? []) as Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>)[0];
    if (!cand) return { kind: "error", code: "EMPTY", ...usage };
    const reason = cand.finishReason ?? "STOP";
    if (GEMINI_REFUSAL.has(reason)) return { kind: "refused", ...usage };
    if (reason === "MAX_TOKENS") return { kind: "error", code: "MAX_TOKENS", ...usage };
    if (reason !== "STOP") return { kind: "error", code: `FINISH_${reason}`.slice(0, 100), ...usage };
    return parseJsonOutput((cand.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join(""), usage);
  };
}

function imageCallerFor(provider: BriefCopyProvider, model: string, apiKey: string): ImageAnalysisCaller {
  if (provider === "openai") return openaiImageCaller(apiKey, model);
  if (provider === "google") return geminiImageCaller(apiKey, model);
  return anthropicImageCaller(apiKey, model);
}

// ───────────────────────── 화면용 조회 ─────────────────────────
type AssetRow = {
  id: string;
  kind: string;
  display_name: string | null;
  mime: string | null;
  bytes: number | null;
  upload_status: string;
  deleted_at: string | null;
  purged_at: string | null;
  object_key: string | null;
  client_id: string | null;
};
const ASSET_COLS = "id, kind, display_name, mime, bytes, upload_status, deleted_at, purged_at, object_key, client_id";

export interface ImageAnalysisRunView {
  id: string;
  provider: string;
  model: string;
  status: string;
  result: ImageAnalysisResult | null;
  createdAt: string;
}
export interface ImageAnalysisPage {
  asset: { id: string; name: string; mime: string | null; bytes: number | null };
  blockReason: string | null;
  runs: ImageAnalysisRunView[];
}

async function readAsset(assetId: string): Promise<Result<AssetRow>> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb.from("source_assets").select(ASSET_COLS).eq("workspace_id", workspace.id).eq("id", assetId).maybeSingle();
  if (error) return fromDbError("imageAnalysis.readAsset", error);
  if (!data || data.kind !== "file") return fail("NOT_FOUND", "자료를 찾을 수 없습니다.");
  return ok(data as AssetRow);
}

/** 분석 화면: 자산 정보·조건 안내·최근 기록 5개(휴지통·영구 삭제 자산은 결과를 보이지 않음) */
export async function getImageAnalysisPage(assetId: string): Promise<Result<ImageAnalysisPage>> {
  const a = await readAsset(assetId);
  if (!a.ok) return a;
  const row = a.data;
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("image_analysis_runs")
    .select("id, provider, model, status, result, created_at")
    .eq("asset_id", row.id)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) return fromDbError("imageAnalysis.runs", error);
  const hidden = !!(row.deleted_at || row.purged_at);
  return ok({
    asset: { id: row.id, name: row.display_name ?? "이름 없음", mime: row.mime, bytes: row.bytes },
    blockReason: imageAnalysisBlockReason(row),
    runs: (data ?? []).map((r) => {
      const checked = !hidden && r.status === "succeeded" && r.result ? checkImageAnalysis(r.result) : null;
      return { id: r.id, provider: r.provider, model: r.model, status: r.status, result: checked?.ok ? checked.data : null, createdAt: r.created_at };
    }),
  });
}

// ───────────────────────── 실행 ─────────────────────────
export interface ImageAnalysisOptions {
  provider?: string;
  model?: string;
  /** 개인정보 없음·고객 동의 확인(화면 확인 칸). true 가 아니면 예약·호출 전에 거절한다 */
  consent?: boolean;
}
export interface ImageAnalysisOutcome {
  runId: string;
  reused: boolean;
  result: ImageAnalysisResult;
}

function resolveChoice(opts: ImageAnalysisOptions, hasCaller: boolean) {
  const enabled = enabledBriefCopyProviders();
  if (!hasCaller && (!isImageAnalysisLive() || enabled.length === 0)) return fail("VALIDATION", IMAGE_ANALYSIS_DISABLED_MESSAGE);
  const raw = opts.provider ?? (enabled.includes("anthropic") ? "anthropic" : (enabled[0] ?? "anthropic"));
  if (!(raw in BRIEF_COPY_PROVIDERS)) return fail("VALIDATION", "고를 수 없는 AI 플랫폼입니다.");
  const provider = raw as BriefCopyProvider;
  if (!hasCaller && !enabled.includes(provider)) return fail("VALIDATION", `${BRIEF_COPY_PROVIDERS[provider].label}는 아직 켜져 있지 않습니다. 다른 플랫폼을 골라 주세요.`);
  const model = opts.model === undefined ? defaultBriefCopyModel(provider) : findBriefCopyModel(provider, opts.model);
  if (!model) return fail("VALIDATION", "고를 수 없는 AI 모델입니다.");
  return ok({ provider, model });
}

/** DB 오류 → 안내(DB 의 한글 안내를 살린다) */
function rpcFail<T>(where: string, error: { code?: string; message: string }): Result<T> {
  const m = /^\s*([A-Z_]+):\s*(.*)$/s.exec(error.message ?? "");
  const head = m?.[1] ?? "";
  const detail = m?.[2]?.trim() ?? "";
  if (head === "NOT_FOUND") return fail("NOT_FOUND", "자료를 찾을 수 없습니다.");
  if (head === "VALIDATION" || head === "RATE_LIMITED" || head === "BUDGET_EXCEEDED") return fail("VALIDATION", detail ? `${detail}.` : "지금은 분석할 수 없습니다.");
  console.error(`[${where}]`, error.code, error.message);
  if (head === "BAD_SIGNATURE" || head === "NOT_CONFIGURED") return fail("ERROR", "이미지 설명 분석 설정이 맞지 않습니다. 관리자에게 알려 주세요.");
  return fail("ERROR", "이미지를 분석하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

async function brandRulesOf(clientId: string | null): Promise<string | null> {
  if (!clientId) return null;
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("company_profile_versions").select("brand_rules").eq("client_id", clientId).order("version", { ascending: false }).limit(1).maybeSingle();
  return data?.brand_rules ?? null;
}

/**
 * 분석. 실패해도 예약 행은 마감한다. caller 를 주면(시험) 그 호출기를 쓰고 키 확인을 건너뛴다.
 * fileReader 를 주면(시험) 저장소 대신 그 바이트를 쓴다.
 */
export async function analyzeImage(
  assetId: string,
  opts: ImageAnalysisOptions = {},
  caller?: ImageAnalysisCaller,
  fileReader?: (objectKey: string) => Promise<Uint8Array | null>,
): Promise<Result<ImageAnalysisOutcome>> {
  const choice = resolveChoice(opts, !!caller);
  if (!choice.ok) return choice;
  const { provider, model } = choice.data;
  // 화면 확인 칸을 건너뛴 요청(직접 POST 등)도 여기서 막는다. 시험 호출기를 주입해도 같다
  if (opts.consent !== true) return fail("VALIDATION", IMAGE_ANALYSIS_CONSENT_REQUIRED);

  const a = await readAsset(assetId);
  if (!a.ok) return a;
  const row = a.data;
  const blocked = imageAnalysisBlockReason(row);
  if (blocked || !row.object_key) return fail("VALIDATION", blocked ?? "PNG·JPEG·WEBP 이미지만 분석할 수 있습니다.");
  const mime = row.mime as ImageAnalysisMime;

  const sb = await createSupabaseServerClient();
  let bytes: Uint8Array | null;
  if (fileReader) bytes = await fileReader(row.object_key);
  else {
    const dl = await sb.storage.from(ASSET_BUCKET).download(row.object_key);
    bytes = dl.error || !dl.data ? null : new Uint8Array(await dl.data.arrayBuffer());
  }
  if (!bytes) return fail("NOT_FOUND", "파일을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
  if (bytes.byteLength > IMAGE_ANALYSIS_LIMITS.maxBytes) return fail("VALIDATION", "5MB 이하 이미지만 분석할 수 있습니다.");
  if (!contentMatches(mime, bytes)) return fail("VALIDATION", "파일 내용이 이미지 형식과 맞지 않습니다.");
  // 외부로는 촬영 위치·기기·주석 등 부가 정보를 뺀 바이트만 보낸다. 빼지 못하면 원본을 보내지 않고 거절
  const clean = stripImageMetadata(mime, bytes);
  if (!clean) return fail("VALIDATION", "사진 정보를 정리하지 못해 보내지 않았습니다. 다른 이미지로 시도해 주세요.");

  const userText = imageAnalysisUserText(await brandRulesOf(row.client_id));
  const fileHash = createHash("sha256").update(bytes).digest("hex");
  const inputHash = createHash("sha256").update([fileHash, provider, model.id, IMAGE_ANALYSIS_PROMPT_VERSION, userText].join("|")).digest("hex");
  const signedAt = Date.now();
  const rsv = await sb.rpc("reserve_image_analysis_run", {
    p_asset_id: row.id,
    p_input_hash: inputHash,
    p_provider: provider,
    p_model: model.id,
    p_signed_at: signedAt,
    p_signature: signForDb("img_reserve", [row.id, inputHash, provider, model.id, signedAt].join("|")),
  });
  if (rsv.error) return rpcFail("analyzeImage.reserve", rsv.error);
  const run = rsv.data?.[0];
  if (!run) return fail("ERROR", "이미지를 분석하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  if (run.reused) {
    const prev = await sb.from("image_analysis_runs").select("result").eq("id", run.run_id).single();
    const checked = prev.error ? null : checkImageAnalysis(prev.data.result);
    if (!checked?.ok) return fail("ERROR", "이전 결과를 불러오지 못했습니다.");
    return ok({ runId: run.run_id, reused: true, result: checked.data });
  }

  const call = caller ?? imageCallerFor(provider, model.id, keyOf(provider));
  const res = await call({ mime, base64: Buffer.from(clean).toString("base64"), userText });
  const usage = { model: res.model ?? model.id, inputTokens: res.inputTokens ?? 0, outputTokens: res.outputTokens ?? 0 };
  // 사용량을 모르는 실패는 업체가 처리분을 청구할 수 있어 예약 추정치로 기록한다(브리프 QA-FINAL-E-01 O1 과 같음)
  const unknownUsage = res.kind === "error" && res.inputTokens === undefined;
  const httpRejected = res.kind === "error" && /^(AUTH|PERMISSION|BAD_REQUEST|RATE_LIMIT)$/.test(res.code);
  const est = { inputTokens: IMAGE_ANALYSIS_LIMITS.estimateInputTokens, outputTokens: IMAGE_ANALYSIS_LIMITS.estimateOutputTokens };
  const cost = Math.min(unknownUsage ? (httpRejected ? 0 : estimateCostUsdMicro(model.id, est)) : estimateCostUsdMicro(usage.model, usage), 5_000_000);
  const finish = (status: "succeeded" | "rejected" | "refused" | "failed", extra: { result?: ImageAnalysisResult; problems?: string[]; error?: string }) => {
    const resultText = extra.result ? JSON.stringify(extra.result) : null;
    const problemsText = extra.problems ? JSON.stringify(extra.problems) : null;
    const message = [run.run_id, status, resultText ?? "", problemsText ?? "", extra.error ?? "", usage.inputTokens, usage.outputTokens, cost].join("|");
    return sb.rpc("finish_image_analysis_run", {
      p_run_id: run.run_id,
      p_status: status,
      p_result: resultText as unknown as string,
      p_problems: problemsText as unknown as string,
      p_error_code: (extra.error ?? null) as unknown as string,
      p_input_tokens: usage.inputTokens,
      p_output_tokens: usage.outputTokens,
      p_cost_usd_micro: cost,
      p_signature: signForDb("img_finish", message),
    });
  };

  if (res.kind === "refused") {
    await finish("refused", {});
    return fail("VALIDATION", "AI가 이 이미지는 분석할 수 없습니다. 다른 이미지로 시도해 주세요.");
  }
  if (res.kind === "error") {
    await finish("failed", { error: res.code });
    if (res.code === "AUTH" || res.code === "PERMISSION") return fail("ERROR", `${BRIEF_COPY_PROVIDERS[provider].label} 키가 올바르지 않거나 권한이 없습니다. 관리자에게 알려 주세요.`);
    return fail("ERROR", res.code === "TIMEOUT" ? "AI 응답이 늦어 멈췄습니다. 잠시 후 다시 시도해 주세요." : "이미지를 분석하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  const checked = checkImageAnalysis(res.output);
  if (!checked.ok) {
    await finish("rejected", { problems: checked.problems });
    return fail("VALIDATION", "AI 응답 형식이 맞지 않아 저장하지 못했습니다. 다시 시도해 주세요.");
  }
  const fin = await finish("succeeded", { result: checked.data });
  if (fin.error) return rpcFail("analyzeImage.finish", fin.error);
  return ok({ runId: run.run_id, reused: false, result: checked.data });
}
