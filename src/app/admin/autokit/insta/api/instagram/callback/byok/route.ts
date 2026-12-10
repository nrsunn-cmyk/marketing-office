import type { NextRequest } from "next/server";
import { getUserApiKey } from "@/features/autokit/shared/api-keys";
import { exchangeForLongLivedToken, exchangeInstagramCode, getInstagramAccountInfo } from "@/features/autokit/insta/lib/instagram/client";
import { saveInstaAccount } from "@/features/autokit/insta/lib/instagram/memberAccount";
import { handleCallback, tokenExpiry } from "@/features/autokit/insta/lib/instagram/oauth";

/** Instagram 로그인 방식 연결 뒤 돌아오는 주소 */
export function GET(request: NextRequest) {
  return handleCallback(request, "instagram_login", async (userId, code, redirectUri) => {
    const appId = await getUserApiKey(userId, "meta_app_id");
    const appSecret = await getUserApiKey(userId, "meta_app_secret");
    if (!appId || !appSecret) throw new Error("Instagram 앱 ID·시크릿이 등록되어 있지 않습니다.");
    const short = await exchangeInstagramCode(code, appId, appSecret, redirectUri);
    const long = await exchangeForLongLivedToken(short.access_token, appSecret);
    const info = await getInstagramAccountInfo(long.access_token, short.user_id);
    await saveInstaAccount(userId, {
      ig_user_id: info.igUserId,
      ig_username: info.username,
      page_id: null,
      auth_method: "instagram_login",
      access_token: long.access_token,
      token_expires_at: tokenExpiry(long.expires_in),
    });
    return "/settings?connected=1";
  });
}
