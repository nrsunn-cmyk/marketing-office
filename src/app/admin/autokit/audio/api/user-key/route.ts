import { NextRequest, NextResponse } from "next/server";
import { checkProgramAccessApi } from "@/features/autokit/shared/access";
import { getUserApiKey, maskApiKey, saveUserApiKey } from "@/features/autokit/shared/api-keys";
import { GoogleGenAI } from "@google/genai";
import { GEMINI_MODEL } from "@/features/autokit/audio/lib/gemini";


export async function GET() {
  const access = await checkProgramAccessApi();
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }
  const user = access.user;

  try {
    const key = await getUserApiKey(user.id, "gemini");
    return NextResponse.json({ hasKey: Boolean(key), maskedKey: key ? maskApiKey(key) : null });
  } catch {
    return NextResponse.json({ error: "저장된 API 키를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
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
      const ai = new GoogleGenAI({ apiKey: trimmed, httpOptions: { timeout: 30_000 } });
      const resp = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: "Hello, reply with OK.",
      });
      if (!resp.text) throw new Error("응답이 비어있습니다.");
    } catch {
      return NextResponse.json(
        { error: "Gemini API 키를 확인하지 못했습니다. 키와 모델 사용 권한을 확인해 주세요." },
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
