"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { siteUrl } from "@/server/env";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { getUserApiKey } from "@/features/autokit/shared/api-keys";
import { createClient } from "@/features/autokit/shared/supabase";
import { OAUTH_STATE_COOKIE, threadsUrls } from "@/features/autokit/threads/lib/threads/callback-url";
import { getThreadsAuthorizeUrl } from "@/features/autokit/threads/lib/threads/client";

const SETTINGS = "/admin/autokit/threads/settings";

export async function connectThreadsAccountAction() {
  const user = await requireProgramAccess();
  const appId = await getUserApiKey(user.id, "threads_app_id");
  if (!appId) redirect(`${SETTINGS}?error=meta_app_missing`);
  // 돌아왔을 때 내가 시작한 연결인지 확인하는 1회용 값
  const state = randomUUID();
  (await cookies()).set(OAUTH_STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: siteUrl().startsWith("https:"), path: "/admin/autokit/threads", maxAge: 600 });
  redirect(getThreadsAuthorizeUrl(state, appId, threadsUrls().callback));
}

export async function disconnectThreadsAccountAction() {
  await requireProgramAccess();
  // 모든 관리자가 같이 쓰는 연결이라 누가 연결했든 끊는다
  await (await createClient()).from("autokit_threads_accounts").delete().not("user_id", "is", null);
  revalidatePath(SETTINGS);
}
