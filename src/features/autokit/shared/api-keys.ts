import "server-only";
import { decryptKey, encryptKey } from "./crypto";
import { createClient } from "./supabase";

/** 자동화 도구 공용 API 키. 한 번 등록하면 모든 도구가 같이 쓴다. DB에는 암호문만 둔다. */
export const PROVIDER_LABELS = {
  openai: "OpenAI (GPT — 글 생성)",
  gemini: "Google Gemini (이미지 생성·분석)",
  anthropic: "Anthropic Claude",
  youtube_api_key: "YouTube Data API",
  perplexity: "Perplexity (실시간 주제 수집)",
  threads_app_id: "Threads 앱 ID (Meta 앱 설정 > 기본 설정 하단의 Threads 앱 ID — 맨 위 '앱 ID' 아님)",
  threads_app_secret: "Threads 앱 시크릿 코드 (기본 설정 하단의 Threads 앱 시크릿 코드)",
  meta_app_id: "Instagram 앱 ID",
  meta_app_secret: "Instagram 앱 시크릿 코드",
  facebook_app_id: "Facebook 앱 ID (Facebook 페이지 방식)",
  facebook_app_secret: "Facebook 앱 시크릿 코드 (Facebook 페이지 방식)",
  cronjob_org_api_key: "cron-job.org API 키 (예약 발행)",
  pixabay: "Pixabay API 키 (무료 사진)",
  pexels: "Pexels API 키 (무료 사진)",
  google_client_id: "Google OAuth Client ID (구글 블로그 연결)",
  google_client_secret: "Google OAuth Client Secret (구글 블로그 연결)",
} as const;
export type ApiKeyProvider = keyof typeof PROVIDER_LABELS;
export const ALL_PROVIDERS = Object.keys(PROVIDER_LABELS) as ApiKeyProvider[];

export async function getUserApiKey(userId: string, provider: ApiKeyProvider): Promise<string | null> {
  const { data, error } = await (await createClient()).from("autokit_api_keys").select("api_key").eq("user_id", userId).eq("provider", provider).maybeSingle();
  if (error) throw new Error("API 키를 불러오지 못했습니다.");
  return data ? decryptKey(data.api_key as string, `${userId}:${provider}`) : null;
}

export async function saveUserApiKey(userId: string, provider: ApiKeyProvider, apiKey: string): Promise<void> {
  const { error } = await (await createClient())
    .from("autokit_api_keys")
    .upsert({ user_id: userId, provider, api_key: encryptKey(apiKey.trim(), `${userId}:${provider}`), updated_at: new Date().toISOString() }, { onConflict: "user_id,provider" });
  if (error) throw new Error("API 키를 저장하지 못했습니다.");
}

export async function deleteUserApiKey(userId: string, provider: ApiKeyProvider): Promise<void> {
  const { error } = await (await createClient()).from("autokit_api_keys").delete().eq("user_id", userId).eq("provider", provider);
  if (error) throw new Error("API 키를 삭제하지 못했습니다.");
}

export async function getRegisteredApiKeys(userId: string): Promise<Record<string, { registered: boolean; maskedKey?: string }>> {
  const { data, error } = await (await createClient()).from("autokit_api_keys").select("provider, api_key").eq("user_id", userId);
  if (error) throw new Error("키 목록을 불러오지 못했습니다.");
  const out: Record<string, { registered: boolean; maskedKey?: string }> = {};
  for (const p of ALL_PROVIDERS) {
    const row = data.find((r) => r.provider === p);
    out[p] = row ? { registered: true, maskedKey: maskApiKey(decryptKey(row.api_key as string, `${userId}:${p}`)) } : { registered: false };
  }
  return out;
}

export function maskApiKey(key: string): string {
  return key.length <= 12 ? "••••••••" : `${key.slice(0, 4)}••••••••••••${key.slice(-4)}`;
}
