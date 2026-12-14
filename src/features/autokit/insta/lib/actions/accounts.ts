"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { getUserApiKey, PROVIDER_LABELS } from "@/features/autokit/shared/api-keys";
import { createClient } from "@/features/autokit/shared/supabase";
import { getFacebookAuthorizeUrl, getInstagramAuthorizeUrl } from "@/features/autokit/insta/lib/instagram/client";
import { saveInstaAccount } from "@/features/autokit/insta/lib/instagram/memberAccount";
import { facebookApp } from "@/features/autokit/insta/lib/instagram/meta-app";
import { clearPending, instaUrls, newOAuthState, readPending, tokenExpiry } from "@/features/autokit/insta/lib/instagram/oauth";

const SETTINGS = "/admin/autokit/insta/settings";
const fail = (reason: string): never => redirect(`${SETTINGS}?error=connect_failed&reason=${encodeURIComponent(reason)}`);

/** 연결 시작. 두 방식 모두 본인 Meta 앱이 먼저 등록되어 있어야 한다. */
export async function connectInstagramAccountAction(formData: FormData) {
  const user = await requireProgramAccess();
  const instagram = formData.get("method") === "instagram_login";
  const appId = instagram ? await getUserApiKey(user.id, "meta_app_id") : (await facebookApp(user.id)).id;
  if (!appId) return fail(`${instagram ? PROVIDER_LABELS.meta_app_id : PROVIDER_LABELS.facebook_app_id}가 없습니다. 설정 페이지에서 본인 Meta 앱 값을 먼저 등록해주세요.`);
  const state = await newOAuthState();
  const urls = instaUrls();
  redirect(instagram ? getInstagramAuthorizeUrl(state, appId, urls.instagram_login) : getFacebookAuthorizeUrl(state, appId, urls.facebook_login));
}

/** 페이지 선택 화면에서 고른 계정만 저장한다(Facebook 페이지 방식). */
export async function confirmInstagramAccountAction(formData: FormData) {
  const user = await requireProgramAccess();
  const pending = await readPending(user.id);
  if (!pending) return fail("연결 세션이 만료되었습니다. 다시 시도해주세요.");
  const chosen = pending.candidates.find((c) => c.pageId === formData.get("pageId"));
  if (!chosen) return fail("선택한 페이지를 찾지 못했습니다. 다시 시도해주세요.");
  await saveInstaAccount(user.id, {
    ig_user_id: chosen.igUserId,
    ig_username: chosen.igUsername,
    page_id: chosen.pageId,
    auth_method: "facebook_login",
    access_token: pending.accessToken,
    token_expires_at: tokenExpiry(pending.expiresInSeconds),
  });
  await clearPending();
  revalidatePath(SETTINGS);
  redirect(`${SETTINGS}?connected=1`);
}

export async function disconnectInstagramAccountAction() {
  await requireProgramAccess();
  // 모든 관리자가 같이 쓰는 연결이라 누가 연결했든 끊는다
  await (await createClient()).from("autokit_insta_accounts").delete().not("user_id", "is", null);
  revalidatePath(SETTINGS);
}
