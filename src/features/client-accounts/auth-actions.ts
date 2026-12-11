"use server";

import { redirect } from "next/navigation";
import { fieldErrors, type FormState } from "@/app/_components/form-state";
import { loginEmailSchema, loginInputSchema, passwordPairSchema, signupInputSchema } from "@/contracts";
import { siteUrl } from "@/server/env";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { ACCEPT_MSG, CLIENT_JOIN_PATH, INVITE_EMAIL_MSG, checkInviteEmail, CLIENT_SUSPENDED_MSG, CLIENT_WITHDRAWN_MSG, acceptClientInvite, myClientAccount, recordClientConsent, recordMyClientConsent, withdrawMyClientAccount } from "./server";

/**
 * 고객 가입·로그인(FLOW-D D2). 업무용 src/app/login/actions.ts 는 ALLOWED_USER_EMAILS 밖을 거절하므로 따로 둔다.
 * 가입은 열린 초대가 있는 이메일만 DB 트리거가 허용하고, 고객이 되는 것(초대 수락)과 동의 확인도 DB 가 한다.
 */

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const normEmail = (fd: FormData) => text(fd, "email").trim().toLowerCase();
const WEAK_PASSWORD = "비밀번호가 너무 쉽습니다. 영문과 숫자를 섞어 8자 이상으로 정해 주세요.";
const TRY_LATER = "잠시 후 다시 시도해 주세요.";
/** 가입 요청을 기다리는 한도. 넘으면 결과를 모르는 것이라 실패라고 말하지 않는다 */
const SIGNUP_WAIT_MS = 8000;

/** 동의 체크 두 칸. 빠진 칸만 오류로 돌려준다 */
function missingConsent(fd: FormData): Record<string, string> {
  return {
    ...(text(fd, "agreeTerms") === "on" ? {} : { agreeTerms: "이용약관에 동의해 주세요." }),
    ...(text(fd, "agreePrivacy") === "on" ? {} : { agreePrivacy: "개인정보 수집·이용에 동의해 주세요." }),
  };
}
/** record: 가입 전이면 링크로(recordClientConsent), 로그인했으면 본인 계정으로(recordMyClientConsent) */
async function saveConsent(fd: FormData, record: typeof recordMyClientConsent): Promise<FormState | null> {
  const r = await record(text(fd, "token"), text(fd, "termsVersion"), text(fd, "privacyVersion"));
  if (r.ok) return null;
  if (r.reason === "version") return { message: "동의 문구가 바뀌었습니다. 화면을 새로 고쳐 다시 확인해 주세요." };
  return { message: ACCEPT_MSG[r.reason] };
}

/** /join/<토큰> 가입. 칸: token, email, password, passwordConfirm + 동의 칸 4개 */
export async function clientSignupAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = signupInputSchema.safeParse({ email: normEmail(fd), password: text(fd, "password"), passwordConfirm: text(fd, "passwordConfirm") });
  const errors = { ...(parsed.success ? {} : fieldErrors(parsed.error.issues)), ...missingConsent(fd) };
  if (!parsed.success || Object.keys(errors).length) return { errors };
  // 가입 요청 전에 이 초대의 이메일인지 본다(J1). 확인이 안 되면 가입을 부르지 않는다(보내기 전이라 계정이 없는 것이 확실하다)
  const invite = await checkInviteEmail(text(fd, "token"), parsed.data.email);
  if (!invite.ok) {
    if (invite.reason === "email") return { errors: { email: INVITE_EMAIL_MSG.email } };
    if (invite.reason === "closed") return { message: INVITE_EMAIL_MSG.closed };
    return { message: ACCEPT_MSG[invite.reason] };
  }
  const bad = await saveConsent(fd, recordClientConsent);
  if (bad) return bad;

  const join = `${CLIENT_JOIN_PATH}${text(fd, "token")}`;
  // 가입 폼으로 돌려주면 멈춘 DB 를 다시 읽다 오류 화면이 뜬다(쿠키가 바뀌어 화면을 다시 그린다). DB 를 읽지 않는 안내로 보낸다
  const unsure = `${join}?sent=unknown`;
  const { email, password } = parsed.data;
  const supabase = await createSupabaseServerClient({ timeoutMs: 30_000 });
  // 8초에 안내하되 요청은 바로 끊지 않는다. 끊으면 메일 링크를 확인할 값(PKCE)이 지워져, 늦게 온 메일의 링크가 열리지 않는다
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<null>((resolve) => { timer = setTimeout(resolve, SIGNUP_WAIT_MS, null); });
  const result = await Promise.race([
    supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${siteUrl()}/auth/callback?next=${join}` } }),
    waited,
  ])
    .catch(() => null) // auth-js 가 인증 오류가 아닌 것은 던진다. 요청을 보낸 뒤일 수 있어 결과를 모르는 것으로 본다
    .finally(() => clearTimeout(timer));
  if (!result) {
    console.error("[clientSignup]", "NO_RESULT");
    redirect(unsure);
  }
  const { data, error } = result;
  // 이미 가입된 이메일인지 알려 주지 않는다(업무 가입과 같음)
  if (error && error.code !== "user_already_exists") {
    console.error("[clientSignup]", error.status, error.code);
    if (error.code === "weak_password") return { errors: { password: WEAK_PASSWORD } };
    if (error.status === 429) return { message: `메일 발송 한도에 걸렸습니다. ${TRY_LATER}` };
    // 응답을 못 받았거나(0, 없음) 서버 오류(5xx)면 이미 가입됐는지 모른다.
    // 초대 이메일은 위에서 먼저 확인했다. 라이브러리 오류 문구로 거절을 가리지 않는다(J1, QA-JOIN-SUBMIT-02)
    if (!error.status || error.status >= 500) redirect(unsure);
    return { message: "가입하지 못했습니다. 초대받은 이메일이 맞는지 확인해 주세요." };
  }
  // 메일 확인을 끈 환경에서는 바로 로그인된다
  if (data?.session && !(await saveConsent(fd, recordMyClientConsent)) && (await acceptClientInvite(text(fd, "token"))).ok) redirect("/my");
  redirect(`${join}?sent=1`);
}

/** /my/login·/join/<토큰> 로그인. 칸: email, password, token(초대 화면에서만). 고객이 아니면 이 브라우저에서만 로그아웃한다 */
export async function clientLoginAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = loginInputSchema.safeParse({ email: normEmail(fd), password: text(fd, "password") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error.issues) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.code === "email_not_confirmed") return { message: "메일 인증이 아직 끝나지 않았습니다. 가입할 때 받은 메일의 링크를 눌러 주세요." };
    if (error.code === "invalid_credentials") return { message: "이메일 또는 비밀번호가 올바르지 않습니다." };
    if (error.code === "user_banned") return { message: CLIENT_WITHDRAWN_MSG };
    console.error("[clientLogin]", error.status, error.code);
    return { message: error.status === 429 ? `요청이 너무 많습니다. ${TRY_LATER}` : `로그인하지 못했습니다. ${TRY_LATER}` };
  }
  const token = text(fd, "token");
  const accepted = token ? await acceptClientInvite(token) : null;
  if (accepted?.ok) redirect("/my");
  // 동의만 남았으면 로그인을 살려 초대 화면에서 동의하게 한다(초대 이메일과 같은 것이 이미 확인된 사람)
  if (accepted?.reason === "consent") redirect(`${CLIENT_JOIN_PATH}${token}`);
  const me = await myClientAccount();
  // 이미 고객이면 이번 초대 연결만 실패한 것이라 로그인은 살린다
  if (me?.client) redirect(accepted ? `/my?invite=${accepted.reason}` : "/my");
  await supabase.auth.signOut({ scope: "local" });
  if (me?.suspended) return { message: CLIENT_SUSPENDED_MSG };
  if (!me) return { message: `로그인하지 못했습니다. ${TRY_LATER} 계속되면 나다움에 문의해 주세요.` };
  return { message: accepted ? accepted.message : "고객 계정이 아닙니다. 처음이라면 받은 초대 링크로 들어와 주세요." };
}

/** 로그인한 채 /join/<토큰> 에 온 사람의 「연결하기」. 칸: token + 동의 칸 4개. 본인 동의를 남긴 뒤에만 연결한다 */
export async function clientAcceptInviteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const errors = missingConsent(fd);
  if (Object.keys(errors).length) return { errors };
  const bad = await saveConsent(fd, recordMyClientConsent);
  if (bad) return bad;
  const r = await acceptClientInvite(text(fd, "token"));
  if (!r.ok) return { message: r.message };
  redirect("/my");
}

/** /my/forgot-password. 칸: email. 계정이 있는지, 한도에 걸렸는지 알려 주지 않는다(같은 안내로 보낸다) */
export async function clientForgotPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const parsed = loginEmailSchema.safeParse(normEmail(fd));
  if (!parsed.success) return { errors: { email: parsed.error.issues[0]!.message } };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, { redirectTo: `${siteUrl()}/auth/callback?next=/reset-password` });
  if (error) console.error("[clientForgot]", error.status, error.code);
  redirect("/my/forgot-password?sent=1");
}

/** /my/reset-password. 칸: password, passwordConfirm. 메일 링크로 로그인된 고객만 */
export async function clientResetPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const me = await myClientAccount();
  if (!me?.client || me.suspended) redirect("/my/login");
  const parsed = passwordPairSchema.safeParse({ password: text(fd, "password"), passwordConfirm: text(fd, "passwordConfirm") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error.issues) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") return { errors: { password: "지금 쓰는 비밀번호와 다른 비밀번호로 정해 주세요." } };
    if (error.code === "weak_password") return { errors: { password: WEAK_PASSWORD } };
    console.error("[clientReset]", error.status, error.code);
    return { message: `비밀번호를 바꾸지 못했습니다. ${TRY_LATER}` };
  }
  return { ok: true, message: "비밀번호를 바꿨습니다. 다음부터 새 비밀번호로 로그인해 주세요." };
}

export async function clientSignOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/my/login");
}

/** /my 고객 탈퇴(이용 종료, 데이터는 남는다). 칸: email(확인), password, confirm(on). 성공하면 /my/login?left=1(Front 2b1f199 계약). 비밀번호로 다시 로그인한 세션만 DB 가 받는다 */
export async function clientWithdrawAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const me = await myClientAccount();
  if (!me?.client || me.suspended) redirect("/my/login");
  const supabase = await createSupabaseServerClient();
  const email = normEmail(fd);
  const password = text(fd, "password");
  // 남의 계정으로 로그인이 바뀌지 않게 지금 로그인한 이메일과 같은지 먼저 본다
  const { data } = await supabase.auth.getUser();
  const errors = {
    ...(email && email === data.user?.email?.toLowerCase() ? {} : { email: "로그인한 이메일과 다릅니다." }),
    ...(password ? {} : { password: "비밀번호를 입력해 주세요." }),
    ...(text(fd, "confirm") === "on" ? {} : { confirm: "탈퇴 내용을 확인하고 체크해 주세요." }),
  };
  if (Object.keys(errors).length) return { errors };
  const login = await supabase.auth.signInWithPassword({ email, password });
  if (login.error) {
    if (login.error.code === "invalid_credentials") return { errors: { password: "비밀번호가 맞지 않습니다." } };
    console.error("[clientWithdraw]", login.error.status, login.error.code);
    return { message: `비밀번호를 확인하지 못했습니다. ${TRY_LATER}` };
  }
  if (!(await withdrawMyClientAccount(email))) return { message: `탈퇴하지 못했습니다. ${TRY_LATER} 계속되면 나다움에 문의해 주세요.` };
  // DB 가 세션을 지웠으므로 이 기기의 쿠키만 지운다
  await supabase.auth.signOut({ scope: "local" });
  redirect("/my/login?left=1");
}
