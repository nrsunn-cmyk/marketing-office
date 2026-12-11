"use server";

import { revalidatePath } from "next/cache";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { ALL_PROVIDERS, deleteUserApiKey, saveUserApiKey, type ApiKeyProvider } from "@/features/autokit/shared/api-keys";

export async function saveApiKeyAction(formData: FormData): Promise<void> {
  const user = await requireProgramAccess();
  const provider = String(formData.get("provider")) as ApiKeyProvider;
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  if (!ALL_PROVIDERS.includes(provider) || !apiKey || apiKey.length > 500) return;
  await saveUserApiKey(user.id, provider, apiKey);
  revalidatePath("/admin/autokit/video/settings");
}

export async function deleteApiKeyAction(formData: FormData): Promise<void> {
  const user = await requireProgramAccess();
  const provider = String(formData.get("provider")) as ApiKeyProvider;
  if (!ALL_PROVIDERS.includes(provider)) return;
  await deleteUserApiKey(user.id, provider);
  revalidatePath("/admin/autokit/video/settings");
}
