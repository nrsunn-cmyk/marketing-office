import { NextRequest, NextResponse } from "next/server";
import { checkProgramAccessApi } from "@/features/autokit/shared/access";
import { getUserApiKey } from "@/features/autokit/shared/api-keys";
import { detectAudioType, analyzeSpeech, analyzeMusic } from "@/features/autokit/audio/lib/gemini";
import { deleteGeminiFile, isAllowedFileRef, isOwnFile, waitUntilActive } from "@/features/autokit/audio/lib/geminiFiles";
import { AnalysisMode } from "@/features/autokit/audio/lib/types";

export const maxDuration = 300; // 긴 녹음 분석 대비

// 오디오 분석: 파일은 /api/upload/start·chunk로 회원 본인 Gemini 파일 저장소에 먼저 올리고,
// 여기서는 그 파일 주소(fileUri)로 분석한다(Vercel 본문 한도 4.5MB 회피). 분석 뒤 파일은 지운다.
export async function POST(req: NextRequest) {
  const access = await checkProgramAccessApi();
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }


  const startedAt = Date.now();
  let fileName = "";
  let apiKey: string | null = null;
  try {
    apiKey = await getUserApiKey(access.user.id, "gemini");
    if (!apiKey) {
      return NextResponse.json(
        {
          error: "관리자 공용 Google Gemini API 키가 등록되어 있지 않습니다. 화면 위 [API 키 설정]에서 공용 키를 등록해주세요.",
          needKey: true,
        },
        { status: 400 }
      );
    }
    // 2. 올린 파일 정보 확인
    const body = (await req.json()) as {
      fileName?: string;
      fileUri?: string;
      mimeType?: string;
      mode?: AnalysisMode;
      context?: string;
      specialRequest?: string;
    };
    fileName = typeof body.fileName === "string" ? body.fileName : "";
    const fileUri = typeof body.fileUri === "string" ? body.fileUri : "";
    const mimeType = typeof body.mimeType === "string" && body.mimeType.startsWith("audio/") ? body.mimeType : "audio/mp3";
    const mode: AnalysisMode = body.mode === "speech" || body.mode === "music" ? body.mode : "auto";
    const context = typeof body.context === "string" ? body.context.slice(0, 2000) : "";
    const specialRequest = typeof body.specialRequest === "string" ? body.specialRequest.slice(0, 2000) : "";

    if (!isAllowedFileRef(fileName, fileUri)) {
      fileName = "";
      return NextResponse.json({ error: "오디오 파일이 전달되지 않았습니다. 파일을 다시 올려주세요." }, { status: 400 });
    }

    if (!isOwnFile(access.user.id, fileName)) {
      fileName = ""; // finally에서 남의 음원을 지우지 않게 한다.
      return NextResponse.json({ error: "본인이 올린 음원만 분석할 수 있습니다." }, { status: 403 });
    }

    // 3. Google이 파일 처리를 끝낼 때까지 대기
    await waitUntilActive(apiKey, fileName);

    // 4. 모드 판별 및 분석 분기
    let targetMode: "speech" | "music" = "speech";
    if (mode === "auto") {
      try {
        targetMode = await detectAudioType(apiKey, fileUri, mimeType);
      } catch (err) {
        console.warn("Auto detect failed, fallback to speech:", err);
        targetMode = "speech";
      }
    } else {
      targetMode = mode;
    }

    // 5. 정밀 분석 실행. 남은 시간만 기다려, 늦어도 오류 안내와 파일 삭제까지 마친다
    const timeoutMs = (maxDuration - 20) * 1000 - (Date.now() - startedAt);
    if (targetMode === "speech") {
      const speechData = await analyzeSpeech(apiKey, fileUri, mimeType, timeoutMs, context, specialRequest);
      return NextResponse.json({
        success: true,
        mode: "speech",
        data: speechData,
      });
    } else {
      const musicData = await analyzeMusic(apiKey, fileUri, mimeType, timeoutMs, context, specialRequest);
      return NextResponse.json({
        success: true,
        mode: "music",
        data: musicData,
      });
    }
  } catch (err: unknown) {
    console.error("Audio analysis API error:", err);
    const message = err instanceof Error ? err.message : "오디오 분석 중 오류가 발생했습니다.";
    return NextResponse.json({ error: message }, { status: 500 });
  } finally {
    if (fileName && apiKey) await deleteGeminiFile(apiKey, fileName);
  }
}
