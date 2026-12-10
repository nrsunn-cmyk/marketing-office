import "server-only";
import { decryptKey, encryptKey } from "./crypto";
import { createClient } from "./supabase";

/** 자동화 도구 공용 API 키. 한 번 등록하면 모든 도구가 같이 쓴다. DB에는 암호문만 둔다. */
export type ApiKeyProvider = "openai" | "gemini" | "anthropic" | "youtube_api_key";
export const ALL_PROVIDERS: ApiKeyProvider[] = ["openai", "gemini", "anthropic", "youtube_api_key"];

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
