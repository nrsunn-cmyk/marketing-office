import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { allowedEmailsFromEnv, isAllowedEmail } from "@/server/auth/allowlist";
import { myClientAccount } from "@/features/client-accounts/server";
import { safeNextPath } from "@/server/auth/redirect";
import { getSignedInHome } from "@/server/auth/session";
import { siteUrl } from "@/server/env";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * 메일 링크(가입 확인·비밀번호 재설정)가 돌아오는 곳. 두 가지 링크 모양을 받는다.
 * 1) ?code=…  : Supabase 기본 메일. 요청한 브라우저에 남은 확인값으로 세션을 만든다(PKCE).
 * 2) ?token_hash=…&type=… : 우리 메일 양식(supabase/templates). 다른 기기에서 열어도 된다.
 * 세션을 만든 뒤 허용 계정인지 다시 확인한다.
 * 고객(FLOW-D): 허용 목록에 없다. 초대 화면(/join/<토큰>)으로 돌아오는 링크만 로그인을 살려 초대를 받게 하고,
 * 비밀번호 재설정 링크(/reset-password)는 고객 계정이 확인되면 고객용 재설정 화면으로 보내고,
 * 토큰이 없는 우리 메일 양식의 가입 확인은 로그아웃한 뒤 고객 로그인 화면에서 초대 링크를 다시 열게 안내한다.
 */
const CLIENT_JOIN = /^\/join\/[A-Za-z0-9_-]{43}$/;
const CLIENT_RESET_PATH = "/my/reset-password";
const OTP_TYPES = new Set<EmailOtpType>(["signup", "email", "recovery", "invite", "email_change"]);

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNextPath(params.get("next"));
  const to = (path: string) => NextResponse.redirect(new URL(path, siteUrl()));

  const supabase = await createSupabaseServerClient();
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;

  let email: string | undefined;
  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.user) return to("/login?error=link_invalid");
    email = data.user.email;
  } else if (tokenHash && type && OTP_TYPES.has(type)) {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error || !data.user) return to("/login?error=link_invalid");
    email = data.user.email;
  } else {
    return to("/login?error=link_invalid");
  }

  if (!isAllowedEmail(email, allowedEmailsFromEnv())) {
    if (CLIENT_JOIN.test(next)) return to(next);
    if (next === "/reset-password") {
      const me = await myClientAccount();
      if (me?.client && !me.suspended) return to(CLIENT_RESET_PATH);
    }
    await supabase.auth.signOut();
    if (type === "signup") return to("/my/login?confirmed=1");
    return to("/login?error=not_allowed");
  }
  return to(next === "/" ? await getSignedInHome() : next);
}
