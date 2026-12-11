import type { NextRequest } from "next/server";
import { exchangeFacebookCode, exchangeForLongLivedFacebookToken, findInstagramBusinessAccounts } from "@/features/autokit/insta/lib/instagram/client";
import { facebookApp } from "@/features/autokit/insta/lib/instagram/meta-app";
import { handleCallback, setPending } from "@/features/autokit/insta/lib/instagram/oauth";

/** Facebook 페이지 방식 연결 뒤 돌아오는 주소. 어느 페이지로 연결할지는 다음 화면에서 고른다. */
export function GET(request: NextRequest) {
  return handleCallback(request, "facebook_login", async (userId, code, redirectUri) => {
    const { id, secret } = await facebookApp(userId);
    if (!id || !secret) throw new Error("Facebook 앱 ID·시크릿이 등록되어 있지 않습니다.");
    const long = await exchangeForLongLivedFacebookToken(await exchangeFacebookCode(code, id, secret, redirectUri), id, secret);
    await setPending(userId, { ...long, candidates: await findInstagramBusinessAccounts(long.accessToken) });
    return "/accounts/select";
  });
}
