import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthForm, EmailField } from "../_components/auth-form";
import { AuthShell, authStyles as s } from "../_components/auth-shell";
import { forgotPasswordAction } from "../login/actions";
import { AUTH_RECOVERY_COPY } from "../_components/auth-recovery-copy";

export const metadata: Metadata = { title: "비밀번호 찾기 · 마케팅 업무실" };

export default function ForgotPasswordPage({ searchParams }: PageProps<"/forgot-password">) {
  return (
    <AuthShell
      title="비밀번호 재설정"
      subtitle="가입된 이메일로 비밀번호 재설정 링크를 보내 드립니다."
      footer={
        <Link href="/login" className={s.link}>
          로그인 화면으로 돌아가기
        </Link>
      }
    >
      <Suspense fallback={null}>
        <ForgotBody searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function ForgotBody({ searchParams }: { searchParams: PageProps<"/forgot-password">["searchParams"] }) {
  const params = await searchParams;
  if (params.sent === "1") {
    return (
      <>
        <p className={s.notice} role="status">
          가입된 이메일이면 비밀번호 재설정 메일을 보냈습니다. 메일의 링크를 누르면 새 비밀번호를 정할 수 있습니다. 링크는 1시간
          동안 한 번만 쓸 수 있습니다. 링크가 열리지 않으면 이 브라우저에서 다시 열어 보거나 새 링크를 받아 주세요.
        </p>
        {/* UX-SCENARIO-AUDIT-06 A1(AGY 확정 msg_ef5e1d8e8e87): 로그인 화면까지 돌아가지 않고 다시 요청 */}
        <p className={s.help} data-resend="">
          {AUTH_RECOVERY_COPY.resendNote}{" "}
          <Link href="/forgot-password" className={s.link}>
            {AUTH_RECOVERY_COPY.resendLink}
          </Link>
        </p>
      </>
    );
  }
  return (
    <AuthForm action={forgotPasswordAction} submitLabel="재설정 링크 받기" pendingLabel="재설정 링크 전송 중…">
      <EmailField label="가입한 이메일 주소" />
    </AuthForm>
  );
}
