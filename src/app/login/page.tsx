import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { safeReturnPath } from "@/server/auth/redirect";
import { getSessionUser, resolveSignedInDestination } from "@/server/auth/session";
import { AuthForm, EmailField, PasswordField } from "../_components/auth-form";
import { AuthShell, authStyles as s } from "../_components/auth-shell";
import { loginAction } from "./actions";

export const metadata: Metadata = { title: "로그인 · NADAUM" };

/** 메일 링크(가입 확인·비밀번호 재설정)에서 돌아왔을 때의 안내 */
const ERRORS: Record<string, string> = {
  link_invalid:
    "링크를 쓸 수 없습니다. 만료되었거나 이미 사용된 링크일 수 있고, 메일 종류에 따라 요청한 브라우저에서만 열리는 링크도 있습니다. 비밀번호 재설정이었다면 새 링크를 받아 주세요. 가입 확인 메일이었다면 인증은 끝났을 수 있으니 로그인해 보세요.",
  not_allowed: "이 계정은 이 업무실에 접근할 수 없습니다.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthShell
      title={<>AI 마케팅 <em>업무실</em></>}
      subtitle="업무실 계정(이메일·비밀번호)으로 로그인하세요."
      tab="login"
      footer="허용된 이메일 계정으로 안전하게 로그인합니다."
    >
      <Suspense fallback={null}>
        <LoginStatus searchParams={searchParams} />
      </Suspense>
      <AuthForm action={loginAction} submitLabel="로그인" pendingLabel="로그인 중…">
        <Suspense fallback={null}>
          <ReturnField searchParams={searchParams} />
        </Suspense>
        <EmailField />
        <PasswordField
          name="password"
          label="비밀번호"
          autoComplete="current-password"
          placeholder="비밀번호"
          labelLink={{ href: "/forgot-password", text: "비밀번호 찾기" }}
        />
      </AuthForm>
    </AuthShell>
  );
}

/** 요청마다 달라지는 부분: 이미 로그인했는지, 메일 링크에서 돌아온 안내 */
async function LoginStatus({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  // H1: 이미 로그인했으면 돌아갈 주소(next, 서버가 다시 검사)로, 없거나 허용 밖이면 역할별 첫 화면으로
  if (await getSessionUser()) redirect(await resolveSignedInDestination(params.next));
  const error = typeof params.error === "string" ? ERRORS[params.error] : undefined;
  return (
    <div className={s.statusArea}>
      {params.confirmed === "1" && (
        <p className={s.notice} role="status">
          메일 인증이 끝났습니다. 로그인해 주세요.
        </p>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      {/* 만료된 메일 링크는 누구 것인지 알 수 없어 고객도 이 화면으로 온다(FLOW-D-CLIENT-RESET-01) */}
      {params.error === "link_invalid" && (
        <p className={s.help}>
          고객 계정이라면{" "}
          <Link href="/my/login" className={s.link}>
            고객 로그인
          </Link>
          에서 다시 시도해 주세요.
        </p>
      )}
    </div>
  );
}

/**
 * H1: 로그인 뒤 돌아갈 주소를 폼 숨은 칸으로 넘긴다(화면 변화 없음). 검사를 통과한 값만 넣고, 로그인 때 서버가 한 번 더 검사한다.
 * 요청마다 다른 값이라 Suspense 안에서 그린다.
 */
async function ReturnField({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const back = safeReturnPath((await searchParams).next);
  return back ? <input type="hidden" name="next" value={back} /> : null;
}
