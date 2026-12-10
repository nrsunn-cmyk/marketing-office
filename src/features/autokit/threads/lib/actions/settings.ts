"use server";

import { revalidatePath } from "next/cache";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { ALL_PROVIDERS, deleteUserApiKey, saveUserApiKey, type ApiKeyProvider } from "@/features/autokit/shared/api-keys";
import { attachSchedulers, detachSchedulers } from "@/features/autokit/shared/scheduler";

const SETTINGS = "/admin/autokit/threads/settings";
const CRON: ApiKeyProvider = "cronjob_org_api_key";

export interface SaveApiKeyState {
  error?: string;
  success?: boolean;
}

export async function saveApiKeyAction(_prev: SaveApiKeyState, formData: FormData): Promise<SaveApiKeyState> {
  const user = await requireProgramAccess();
  const provider = String(formData.get("provider")) as ApiKeyProvider;
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  if (!ALL_PROVIDERS.includes(provider)) return { error: "알 수 없는 provider입니다." };
  if (!apiKey || apiKey.length > 500) return { error: "API 키를 입력해주세요." };
  try {
    if (provider === CRON) await detachSchedulers(user.id);
    await saveUserApiKey(user.id, provider, apiKey);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "저장하지 못했습니다." };
  }
  if (provider === CRON) {
    try {
      await attachSchedulers(user.id);
    } catch (e) {
      return { error: `키는 저장했지만 예약 실행 작업을 켜지 못했습니다. ${e instanceof Error ? e.message : ""}`.trim() };
    }
  }
  revalidatePath(SETTINGS);
  return { success: true };
}

export async function deleteApiKeyAction(formData: FormData) {
  const user = await requireProgramAccess();
  const provider = String(formData.get("provider")) as ApiKeyProvider;
  if (!ALL_PROVIDERS.includes(provider)) return;
  if (provider === CRON) await detachSchedulers(user.id);
  await deleteUserApiKey(user.id, provider);
  revalidatePath(SETTINGS);
}
