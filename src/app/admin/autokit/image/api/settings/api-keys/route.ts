import { NextResponse } from "next/server";
import { checkProgramAccessApi } from "@/features/autokit/shared/access";
import { ALL_PROVIDERS, deleteUserApiKey, getRegisteredApiKeys, saveUserApiKey, type ApiKeyProvider } from "@/features/autokit/shared/api-keys";

const oops = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : "처리하지 못했습니다." }, { status: 500 });

export async function GET() {
  const access = await checkProgramAccessApi();
  if (!access.allowed) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    return NextResponse.json({ keys: await getRegisteredApiKeys(access.user.id) });
  } catch (e) {
    return oops(e);
  }
}

export async function POST(request: Request) {
  const access = await checkProgramAccessApi();
  if (!access.allowed) return NextResponse.json({ error: access.error }, { status: access.status });
  const body = (await request.json().catch(() => null)) as { provider?: unknown; apiKey?: unknown } | null;
  if (!ALL_PROVIDERS.includes(body?.provider as ApiKeyProvider)) return NextResponse.json({ error: "지원하지 않는 API 프로바이더입니다." }, { status: 400 });
  if (typeof body?.apiKey !== "string" || !body.apiKey.trim() || body.apiKey.length > 1000) return NextResponse.json({ error: "API 키를 입력해주세요." }, { status: 400 });
  try {
    await saveUserApiKey(access.user.id, body.provider as ApiKeyProvider, body.apiKey);
    return NextResponse.json({ success: true, message: "API 키가 성공적으로 등록되었습니다." });
  } catch (e) {
    return oops(e);
  }
}

export async function DELETE(request: Request) {
  const access = await checkProgramAccessApi();
  if (!access.allowed) return NextResponse.json({ error: access.error }, { status: access.status });
  const provider = new URL(request.url).searchParams.get("provider");
  if (!ALL_PROVIDERS.includes(provider as ApiKeyProvider)) return NextResponse.json({ error: "삭제할 프로바이더를 지정해주세요." }, { status: 400 });
  try {
    await deleteUserApiKey(access.user.id, provider as ApiKeyProvider);
    return NextResponse.json({ success: true, message: "API 키가 삭제되었습니다." });
  } catch (e) {
    return oops(e);
  }
}
