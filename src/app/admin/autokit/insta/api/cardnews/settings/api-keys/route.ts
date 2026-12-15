// AUTOKIT-CARDNEWS-01: 원본 /api/settings/api-keys(카드뉴스 설정 화면용). 저장·삭제는 다른 자동화 도구와 같은 공용 키 액션을 그대로 부른다
// (공용 autokit_api_keys 암호문, cron-job.org 키는 예약 실행 작업 끄고 켜기 포함).
import { NextResponse } from "next/server";
import { checkProgramAccessApi } from "@/features/autokit/insta/cardnews/lib/access";
import { ALL_PROVIDERS, getRegisteredApiKeys, type SettingsKeyProvider } from "@/features/autokit/insta/cardnews/lib/apiKeys";
import { deleteApiKeyAction, saveApiKeyAction } from "@/features/autokit/shared/api-key-actions";

const isProvider = (v: unknown): v is SettingsKeyProvider => typeof v === "string" && (ALL_PROVIDERS as string[]).includes(v);

export async function GET() {
  const access = await checkProgramAccessApi();
  if (!access.allowed) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    return NextResponse.json({ keys: await getRegisteredApiKeys(access.user.id) });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await checkProgramAccessApi();
  if (!access.allowed) return NextResponse.json({ error: access.error }, { status: access.status });
  const { provider, apiKey } = (await request.json().catch(() => ({}))) as { provider?: unknown; apiKey?: unknown };
  if (!isProvider(provider)) return NextResponse.json({ error: "지원하지 않는 API 프로바이더입니다." }, { status: 400 });
  if (typeof apiKey !== "string" || !apiKey.trim()) return NextResponse.json({ error: "API 키를 입력해주세요." }, { status: 400 });
  const form = new FormData();
  form.set("provider", provider);
  form.set("apiKey", apiKey);
  const result = await saveApiKeyAction({}, form);
  if (result.error) return NextResponse.json({ error: result.error }, { status: 500 });
  return NextResponse.json({ success: true, message: "API 키가 성공적으로 등록되었습니다." });
}

export async function DELETE(request: Request) {
  const access = await checkProgramAccessApi();
  if (!access.allowed) return NextResponse.json({ error: access.error }, { status: access.status });
  const provider = new URL(request.url).searchParams.get("provider");
  if (!isProvider(provider)) return NextResponse.json({ error: "삭제할 프로바이더를 지정해주세요." }, { status: 400 });
  const form = new FormData();
  form.set("provider", provider);
  try {
    await deleteApiKeyAction(form);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
  return NextResponse.json({ success: true, message: "API 키가 삭제되었습니다." });
}
