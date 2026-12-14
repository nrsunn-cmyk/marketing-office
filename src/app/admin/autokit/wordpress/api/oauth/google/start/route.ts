import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { checkProgramAccessApi } from "@/features/autokit/wordpress/lib/access";
import { createAdminClient } from "@/features/autokit/shared/supabase";
import { getGoogleApp, authorizeUrl, OAUTH_COOKIE } from "@/features/autokit/wordpress/lib/googleConnect";


// 「구글 연결」 → 회원 본인 구글 앱의 동의 화면으로. 상태값은 무작위 값을 보안 쿠키와 함께 보내 콜백에서 대조한다.
export async function GET(req: Request) {
  const back = new URL("/admin/autokit/wordpress/connect", req.url);
  const access = await checkProgramAccessApi();
  if (!access.allowed) {
    back.searchParams.set("google_error", access.status === 401 ? "login" : "no_access");
    return NextResponse.redirect(back);
  }
  const app = await getGoogleApp((await createAdminClient()), access.user.id);
  if (!app) {
    back.searchParams.set("google_error", "no_app");
    return NextResponse.redirect(back);
  }
  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(authorizeUrl(app.clientId, state));
  res.cookies.set(OAUTH_COOKIE, `${state}.${access.user.id}`, { httpOnly: true, secure: true, sameSite: "lax", path: "/admin/autokit/wordpress/api/oauth/google", maxAge: 600 });
  return res;
}
