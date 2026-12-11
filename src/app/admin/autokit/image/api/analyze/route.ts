import { NextResponse } from "next/server";
import sharp from "sharp";
import { authorize, parseEngine, requireOwnKey } from "@/features/autokit/image/lib/dna/apiGuard";
import { callLlm, LlmError } from "@/features/autokit/image/lib/ai/llm";
import { buildAnalysisSystem, buildAnalysisUser, parseAnalysis } from "@/features/autokit/image/lib/ai/dnaPrompts";
import { paletteFromRgba } from "@/features/autokit/image/lib/dna/palette";
import { nearestAspectRatio, type DnaMode, type TargetImageModel } from "@/features/autokit/image/lib/dna/types";
import { BUCKET, MAX_ANALYSES, toSignedRecord, UUID_RE } from "@/features/autokit/image/lib/dna/records";
import { createAdminClient } from "@/features/autokit/shared/supabase";
import { createClient } from "@/features/autokit/shared/supabase";

export const maxDuration = 300;

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_BYTES = 4 * 1024 * 1024;

/** 이미지 1장을 분석해 결과를 보관함에 저장한다(회원 본인 AI 키, 유료 호출 1건). */
export async function POST(request: Request) {
  try {
    const gate = await authorize();
    if (!gate.ok) return gate.response;
    const userId = gate.auth.user.id;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
    }

    // 새로 올린 이미지(data URL) 또는 저장된 기록으로 「다시 분석」(sourceId — 본인 기록의 원본을 저장소에서 읽음, v1.24)
    let mime: string;
    let bytes: Buffer;
    const m = typeof body.image === "string" ? DATA_URL.exec(body.image) : null;
    if (m) {
      mime = `image/${m[1]}`;
      bytes = Buffer.from(m[2], "base64");
    } else if (typeof body.sourceId === "string" && UUID_RE.test(body.sourceId)) {
      const { data: src } = await (await createClient()).from("autokit_sda_analyses").select("image_path").eq("id", body.sourceId).eq("user_id", userId).maybeSingle();
      const srcPath = (src?.image_path as string | undefined) ?? "";
      if (!srcPath.startsWith(`${userId}/`)) return NextResponse.json({ error: "다시 분석할 원본 이미지를 찾을 수 없습니다. 이미지를 다시 올려 주세요." }, { status: 404 });
      const dl = await (await createAdminClient()).storage.from(BUCKET).download(srcPath);
      if (dl.error || !dl.data) return NextResponse.json({ error: "저장된 원본 이미지를 불러오지 못했습니다(30일이 지나 삭제됐을 수 있습니다). 이미지를 다시 올려 주세요." }, { status: 404 });
      mime = "image/webp";
      bytes = Buffer.from(await dl.data.arrayBuffer());
    } else {
      return NextResponse.json({ error: "이미지 파일(JPG·PNG·WebP)만 분석할 수 있습니다." }, { status: 400 });
    }
    if (bytes.length > MAX_BYTES) return NextResponse.json({ error: "이미지 용량이 너무 큽니다. 더 작은 이미지로 시도해주세요." }, { status: 400 });

    const mode: DnaMode = body.mode === "mutate" ? "mutate" : "replicate";
    const guidance = typeof body.guidance === "string" ? body.guidance : "";
    const mutationLevel = typeof body.mutationLevel === "number" ? Math.min(100, Math.max(0, body.mutationLevel)) : 30;
    const includeImageTag = Boolean(body.includeImageTag);
    const targetModel: TargetImageModel =
      body.targetModel === "gemini-3.1-flash-lite-image" ? "gemini-3.1-flash-lite-image" : "gemini-nano-banana-2.1";

    const engine = parseEngine(body.engine);
    if (!engine.ok) return engine.response;
    const key = await requireOwnKey(userId, engine.provider, engine.label);
    if (!key.ok) return key.response;

    const supabase = await createClient();
    const { count } = await supabase.from("autokit_sda_analyses").select("id", { count: "exact", head: true }).eq("user_id", userId);
    if ((count ?? 0) >= MAX_ANALYSES) {
      return NextResponse.json({ error: `보관함은 ${MAX_ANALYSES}개까지 저장할 수 있습니다. 쓰지 않는 분석을 삭제해주세요.` }, { status: 400 });
    }

    // 종횡비 사전 감지
    const meta = await sharp(bytes).metadata();
    const aspectRatio = nearestAspectRatio(meta.width ?? 1, meta.height ?? 1);

    const promptOptions = {
      mutationLevel,
      includeImageTag,
      targetModel,
      aspectRatio,
    };

    let text: string;
    try {
      text = await callLlm({
        provider: engine.provider,
        model: engine.model,
        apiKey: key.apiKey,
        system: buildAnalysisSystem(mode, new Date().getFullYear(), promptOptions),
        user: buildAnalysisUser(mode, guidance, promptOptions),
        image: { mime, base64: bytes.toString("base64") },
        json: true,
      });
    } catch (err) {
      if (err instanceof LlmError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }

    const result = parseAnalysis(text);
    if (!result) return NextResponse.json({ error: "AI 분석 결과를 읽지 못했습니다. 다시 시도하거나 다른 모델을 선택해보세요." }, { status: 502 });

    // 색상 팔레트는 AI 추측이 아니라 실제 픽셀에서 계산한다.
    const raw = await sharp(bytes).resize(96, 96, { fit: "inside" }).ensureAlpha().raw().toBuffer();
    const palette = paletteFromRgba(raw, 5);
    if (!result.aspectRatio) {
      result.aspectRatio = aspectRatio;
    }

    // 보관용 원본은 긴 변 1600px WebP로 줄여 저장한다.
    const stored = await sharp(bytes).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    const path = `${userId}/${crypto.randomUUID()}.webp`;
    const admin = (await createAdminClient());
    const up = await admin.storage.from(BUCKET).upload(path, stored, { contentType: "image/webp", upsert: false });
    if (up.error) {
      console.error("style-dna upload error:", up.error.message.slice(0, 200));
      return NextResponse.json({ error: "이미지를 저장하지 못했습니다. 잠시 뒤 다시 시도해주세요." }, { status: 500 });
    }

    const title = (result.titleKo || result.titleEn || "새 분석").slice(0, 60);
    const { data, error } = await supabase
      .from("autokit_sda_analyses")
      .insert({
        user_id: userId,
        title,
        mode,
        guidance: guidance.slice(0, 800),
        engine: { provider: engine.provider, model: engine.model },
        image_path: path,
        aspect_ratio: aspectRatio,
        palette,
        result,
        history: [],
      })
      .select("*")
      .single();
    if (error || !data) {
      await admin.storage.from(BUCKET).remove([path]);
      return NextResponse.json({ error: "분석 결과를 저장하지 못했습니다." }, { status: 500 });
    }
    return NextResponse.json({ record: await toSignedRecord(data) });
  } catch (err) {
    console.error("style-dna analyze error:", err instanceof Error ? err.message.slice(0, 200) : "unknown");
    return NextResponse.json({ error: "분석 중 오류가 발생했습니다. 잠시 뒤 다시 시도해주세요." }, { status: 500 });
  }
}
