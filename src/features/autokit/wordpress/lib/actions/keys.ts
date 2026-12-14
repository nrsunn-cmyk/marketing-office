"use server";

// 앱 안 키 등록 — 독립 운영(수강생 배포 키트)에서만. 운영은 메인 사이트 공용 키 등록을 쓴다.
// 키는 로그인한 본인 행(user_api_keys)에만 저장하고, 화면에는 등록 여부만 보인다(값은 다시 내려주지 않음).
// 앱: 자동화 도구 공용 키 표(autokit_api_keys)에 암호문으로 저장한다(다른 도구와 같이 씀).
import { revalidatePath } from "next/cache";
import { IS_STANDALONE } from "@/features/autokit/wordpress/lib/deployment";
import { requireProgramAccess } from "@/features/autokit/wordpress/lib/access";
import { deleteUserApiKey, saveUserApiKey, type ApiKeyProvider } from "@/features/autokit/shared/api-keys";

const PROVIDERS = new Set(["anthropic", "gemini", "google_client_id", "google_client_secret", "perplexity", "youtube_api_key"]);

export interface KeyActionState {
  error?: string;
  ok?: string;
}

export async function saveKeyAction(_prev: KeyActionState, formData: FormData): Promise<KeyActionState> {
  if (!IS_STANDALONE) return { error: "키 등록은 메인 사이트에서 합니다." };
  const user = await requireProgramAccess();
  const provider = String(formData.get("provider") ?? "");
  const apiKey = String(formData.get("api_key") ?? "").trim();
  if (!PROVIDERS.has(provider)) return { error: "알 수 없는 키 종류입니다." };
  if (apiKey.length < 8 || apiKey.length > 500 || /\s/.test(apiKey)) return { error: "키 값을 다시 확인해 주세요(공백 없이 붙여 넣기)." };
  try { await saveUserApiKey(user.id, provider as ApiKeyProvider, apiKey); } catch { return { error: "저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요." }; }
  revalidatePath("/admin/autokit/wordpress/settings");
  return { ok: "저장했습니다." };
}

export async function deleteKeyAction(_prev: KeyActionState, formData: FormData): Promise<KeyActionState> {
  if (!IS_STANDALONE) return { error: "키 삭제는 메인 사이트에서 합니다." };
  const user = await requireProgramAccess();
  const provider = String(formData.get("provider") ?? "");
  if (!PROVIDERS.has(provider)) return { error: "알 수 없는 키 종류입니다." };
  try { await deleteUserApiKey(user.id, provider as ApiKeyProvider); } catch { return { error: "지우지 못했습니다. 잠시 뒤 다시 시도해 주세요." }; }
  revalidatePath("/admin/autokit/wordpress/settings");
  return { ok: "지웠습니다." };
}
