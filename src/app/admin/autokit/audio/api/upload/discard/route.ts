import { NextResponse } from "next/server";
import { checkProgramAccessApi } from "@/features/autokit/shared/access";
import { getUserApiKey } from "@/features/autokit/shared/api-keys";
import { deleteGeminiFile, isAllowedFileRef, isOwnFile } from "@/features/autokit/audio/lib/geminiFiles";

// 분석을 끝내지 못한 음원을 Google에서 지운다. 분석 경로의 삭제와 겹쳐 두 번 불려도 된다.
export async function POST(req: Request) {
  const access = await checkProgramAccessApi();
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const body = (await req.json().catch(() => null)) as { fileName?: unknown; fileUri?: unknown } | null;
  const fileName = typeof body?.fileName === "string" ? body.fileName : "";
  const fileUri = typeof body?.fileUri === "string" ? body.fileUri : "";
  if (!isAllowedFileRef(fileName, fileUri)) {
    return NextResponse.json({ error: "삭제할 음원 정보를 확인해 주세요." }, { status: 400 });
  }

  if (!isOwnFile(access.user.id, fileName)) {
    return NextResponse.json({ error: "본인이 올린 음원만 삭제할 수 있습니다." }, { status: 403 });
  }

  try {
    const apiKey = await getUserApiKey(access.user.id, "gemini");
    if (!apiKey) {
      return NextResponse.json({ error: "관리자 공용 Google Gemini API 키가 등록되어 있지 않습니다.", needKey: true }, { status: 400 });
    }
    await deleteGeminiFile(apiKey, fileName);
    return new NextResponse(null, { status: 204 });
  } catch {
    return NextResponse.json({ error: "음원을 삭제하지 못했습니다." }, { status: 500 });
  }
}
