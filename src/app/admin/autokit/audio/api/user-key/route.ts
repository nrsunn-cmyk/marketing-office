import { NextRequest, NextResponse } from "next/server";
import { checkProgramAccessApi } from "@/features/autokit/shared/access";
import { getUserApiKey, saveUserApiKey } from "@/features/autokit/shared/api-keys";
import { GoogleGenAI } from "@google/genai";
import { GEMINI_MODEL } from "@/features/autokit/audio/lib/gemini";


export async function GET() {
  const access = await checkProgramAccessApi();
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }
  const user = access.user;

  const key = await getUserApiKey(user.id, "gemini");
  if (!key) {
    return NextResponse.json({ hasKey: false, maskedKey: null });
  }

  const masked = key.length > 8 ? `${key.slice(0, 4)}••••${key.slice(-4)}` : "••••••••";
  return NextResponse.json({
    hasKey: true,
    maskedKey: masked,
  });
}

export async function POST(req: NextRequest) {
  const access = await checkProgramAccessApi();
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }
  const user = access.user;

  try {
    const { apiKey } = await req.json();
    if (!apiKey || typeof apiKey !== "string" || !apiKey.trim()) {
      return NextResponse.json({ error: "API 키를 입력해주세요." }, { status: 400 });
    }

    const trimmed = apiKey.trim();

    // 키 유효성 테스트 (분석과 같은 모델로 ping)
    try {
      const ai = new GoogleGenAI({ apiKey: trimmed });
      const resp = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: "Hello, reply with OK.",
      });
      if (!resp.text) throw new Error("응답이 비어있습니다.");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "API 키 검증 실패";
      return NextResponse.json(
        { error: `유효하지 않은 Google Gemini API 키입니다. (${msg})` },
        { status: 400 }
      );
    }

    await saveUserApiKey(user.id, "gemini", trimmed);

    const masked = trimmed.length > 8 ? `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}` : "••••••••";
    return NextResponse.json({
      success: true,
      hasKey: true,
      maskedKey: masked,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "서버 오류가 발생했습니다.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
