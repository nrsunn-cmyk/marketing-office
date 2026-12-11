import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { siteUrl } from "@/server/env";
import { checkProgramAccessApi } from "@/features/autokit/shared/access";
import { getUserApiKey } from "@/features/autokit/shared/api-keys";
import { OAUTH_STATE_COOKIE, threadsUrls } from "@/features/autokit/threads/lib/threads/callback-url";
import { exchangeCodeForToken, exchangeForLongLivedToken, getThreadsUserProfile } from "@/features/autokit/threads/lib/threads/client";
import { saveThreadsAccount } from "@/features/autokit/threads/lib/threads/memberAccount";

/** Threads 연결 뒤 돌아오는 주소. 토큰은 여기서만 다루고 암호화해 저장한다(브라우저로 보내지 않음). */
export async function GET(request: NextRequest) {
  const back = (q: string) => NextResponse.redirect(`${siteUrl()}/admin/autokit/threads/settings?${q}`);
  const access = await checkProgramAccessApi();
  if (!access.allowed) return new NextResponse("Not Found", { status: 404 });
  const jar = await cookies();
  const expected = jar.get(OAUTH_STATE_COOKIE)?.value;
  jar.delete({ name: OAUTH_STATE_COOKIE, path: "/admin/autokit/threads" });
  const code = request.nextUrl.searchParams.get("code");
  if (!code || !expected || request.nextUrl.searchParams.get("state") !== expected) return back("error=connect_failed");
  try {
    const appId = await getUserApiKey(access.user.id, "threads_app_id");
    const appSecret = await getUserApiKey(access.user.id, "threads_app_secret");
    if (!appId || !appSecret) return back("error=meta_app_missing");
    const short = await exchangeCodeForToken(code, appId, appSecret, threadsUrls().callback);
    const long = await exchangeForLongLivedToken(short.access_token, appSecret);
    const profile = await getThreadsUserProfile(long.access_token);
    await saveThreadsAccount(access.user.id, {
      threads_user_id: profile.id,
      username: profile.username ?? null,
      access_token: long.access_token,
      token_expires_at: new Date(Date.now() + long.expires_in * 1000).toISOString(),
    });
    return back("connected=1");
  } catch {
    return back("error=connect_failed");
  }
}
