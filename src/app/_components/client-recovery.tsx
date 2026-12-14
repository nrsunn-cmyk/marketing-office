import Link from "next/link";
import { PASSWORD_HELP } from "@/contracts";
import { AuthForm, EmailField, NewPasswordFields } from "./auth-form";
import { AUTH_RECOVERY_COPY } from "./auth-recovery-copy";
import a from "./auth.module.css";
import { ClientCard } from "./client-shell";
import s from "./client-shell.module.css";
import type { FormState } from "./form-state";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

function LoginHint() {
  return (
    <p className={s.hint}>
      <Link href="/my/login" prefetch={false} className={s.inline}>
        고객 로그인으로 돌아가기
      </Link>
    </p>
  );
}

/** /my/forgot-password. 계정이 있는지는 알려 주지 않는다(서버도 같은 안내로 보낸다) */
export function ClientForgot({ action }: { action: Action }) {
  return (
    <ClientCard title="고객 비밀번호 재설정" lead="가입한 이메일로 비밀번호 재설정 링크를 보내 드립니다.">
      <AuthForm action={action} submitLabel="재설정 링크 받기" pendingLabel="재설정 링크 전송 중…">
        <EmailField label="가입한 이메일 주소" />
      </AuthForm>
      <LoginHint />
    </ClientCard>
  );
}

export function ClientForgotSent() {
  return (
    <ClientCard title="고객 비밀번호 재설정" lead="가입된 이메일이면 재설정 메일을 보냈습니다.">
      <p className={a.notice} role="status">
        메일의 링크를 누르면 새 비밀번호를 정할 수 있습니다. 링크는 1시간 동안 한 번만 쓸 수 있습니다.
      </p>
      <p className={s.hint}>
        {AUTH_RECOVERY_COPY.resendNote}{" "}
        <Link href="/my/forgot-password" prefetch={false} className={s.inline}>
          {AUTH_RECOVERY_COPY.resendLink}
        </Link>
      </p>
      <LoginHint />
    </ClientCard>
  );
}

/** /my/reset-password. 바꾼 뒤에는 빈 폼 대신 안내와 이동 단추 */
export function ClientReset({ email, action }: { email: string; action: Action }) {
  const done = (
    <>
      <p className={a.notice} role="status">
        {AUTH_RECOVERY_COPY.changed}
      </p>
      <div className={s.buttons}>
        <Link href="/my" prefetch={false} className={`${s.btn} ${s.primary}`}>
          내 의뢰 보기
        </Link>
      </div>
    </>
  );
  return (
    <ClientCard title="새 비밀번호 정하기" lead={`${email} 계정의 새 비밀번호를 정해 주세요.`}>
      <AuthForm action={action} submitLabel="비밀번호 바꾸기" pendingLabel="바꾸는 중…" arrow={false} done={done}>
        <NewPasswordFields label="새 비밀번호" help={PASSWORD_HELP} />
      </AuthForm>
    </ClientCard>
  );
}
