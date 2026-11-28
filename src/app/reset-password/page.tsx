import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PASSWORD_HELP } from "@/contracts";
import { getSignedInHome, requireUser } from "@/server/auth/session";
import { AUTH_RECOVERY_COPY, afterChangeLink } from "../_components/auth-recovery-copy";
import { AuthForm, NewPasswordFields } from "../_components/auth-form";
import { AuthShell, authStyles as s } from "../_components/auth-shell";
import { resetPasswordAction } from "../login/actions";

export const metadata: Metadata = { title: "새 비밀번호 · 마케팅 업무실" };

/** 비밀번호 재설정 메일의 링크로 들어오면 로그인된 상태가 된다. 그 상태에서 새 비밀번호를 정한다. */
export default function ResetPasswordPage() {
  return (
    <AuthShell
      title="새 비밀번호 정하기"
      footer={
        <Link href="/workspace" className={s.link}>
          업무실로 가기
        </Link>
      }
    >
      <Suspense fallback={null}>
        <ResetBody />
      </Suspense>
    </AuthShell>
  );
}

async function ResetBody() {
  const user = await requireUser();
  const go = afterChangeLink(await getSignedInHome());
  // UX-SCENARIO-AUDIT-06 A2(AGY 확정 msg_e57e0f13953f): 바꾼 뒤에는 빈 폼 대신 안내와 이동 단추
  const done = (
    <>
      <p className={s.notice} role="status">
        {AUTH_RECOVERY_COPY.changed}
      </p>
      <Link href={go.href} className={s.submit} data-after-change="">
        {go.label}
      </Link>
    </>
  );
  return (
    <div className={s.form}>
      <p className={s.help} style={{ margin: 0, textAlign: "center", fontSize: 14 }}>
        {user.email} 계정의 새 비밀번호를 정해 주세요.
      </p>
      <AuthForm action={resetPasswordAction} submitLabel="비밀번호 바꾸기" pendingLabel="바꾸는 중…" arrow={false} done={done}>
        <NewPasswordFields label="새 비밀번호" help={PASSWORD_HELP} />
      </AuthForm>
    </div>
  );
}
