import Link from "next/link";
import { PASSWORD_HELP } from "@/contracts";
import { AuthForm, EmailField, NewPasswordFields, PasswordField } from "./auth-form";
import a from "./auth.module.css";
import { ClientCard } from "./client-shell";
import s from "./client-shell.module.css";
import type { FormState } from "./form-state";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;
export type InviteCheck = { ok: true; emailMasked: string; companyName: string } | { ok: false };

/** 동의 글 2종은 본문·판이 확정 전이라 자리만 둔다(주인님 결정 대기). 새 법률 문구를 여기서 짓지 않는다 */
const AGREEMENTS = [
  { name: "agreeTerms", label: "[필수] 고객 포털 서비스 이용약관 동의" },
  { name: "agreePrivacy", label: "[필수] 개인정보 수집·이용 동의 (이메일)" },
] as const;

/** /join/<토큰> 본문(FLOW-D D2, AGY 1안 화면 ②). 토큰·업체명은 글자로만 쓴다 */
export function ClientJoin({ token, invite, action }: { token: string; invite: InviteCheck; action: Action }) {
  if (!invite.ok)
    return (
      <ClientCard
        title="유효하지 않거나 만료된 초대 링크입니다"
        lead="초대 링크는 발급 후 7일간 유효하며 한 번만 사용할 수 있습니다. 담당자에게 새 초대 링크를 요청하거나, 접수번호로 바로 조회해 주세요."
      >
        <div className={s.buttons}>
          <Link href="/progress" prefetch={false} className={`${s.btn} ${s.primary}`}>
            접수번호 + 4자리로 조회하기
          </Link>
          <Link href="/my/login" prefetch={false} className={s.btn}>
            이미 계정이 있어요 (로그인)
          </Link>
        </div>
      </ClientCard>
    );

  return (
    <ClientCard title={`${invite.companyName} 진행 포털 초대`} lead={`초대받은 이메일(${invite.emailMasked})과 동일한 이메일로 비밀번호를 설정해 주세요.`}>
      <AuthForm action={action} submitLabel="초대 수락하고 고객 계정 만들기" pendingLabel="만드는 중…">
        <input type="hidden" name="token" value={token} />
        <EmailField label="초대받은 이메일" />
        <NewPasswordFields label="비밀번호" help={PASSWORD_HELP} />
        {AGREEMENTS.map((g) => (
          <div key={g.name} className={s.agree}>
            <label>
              <input type="checkbox" name={g.name} value="on" required />
              {g.label}
            </label>
            <details>
              <summary>내용 보기</summary>
              <p>동의 내용을 준비하고 있습니다. (본문 미확정)</p>
            </details>
          </div>
        ))}
      </AuthForm>
      <p className={s.hint}>
        이미 나다움 고객 계정이 있으신가요? 다시 가입하지 않고 로그인만 하시면 이 의뢰가 기존 계정에 바로 연결됩니다.{" "}
        <Link href={`/my/login?invite=${encodeURIComponent(token)}`} prefetch={false} className={s.inline}>
          로그인하기
        </Link>
      </p>
    </ClientCard>
  );
}

/** 가입 신청 뒤 안내. 초대 상태와 상관없이 같다 */
export function ClientJoinSent() {
  return (
      <ClientCard title="확인 메일을 보냈습니다" lead="메일의 링크를 누른 뒤, 받은 초대 링크를 다시 열어 로그인해 주세요.">
        <p className={a.notice} role="status">
          메일이 보이지 않으면 스팸함도 확인해 주세요.
        </p>
      </ClientCard>
    );

}

/** /my/login 폼(화면 ③). invite: 초대 화면에서 왔을 때의 토큰 */
export function ClientLogin({ invite, confirmed, action }: { invite: string | null; confirmed: boolean; action: Action }) {
  return (
    <>
      {confirmed && (
        <p className={a.notice} role="status">
          이메일 확인이 끝났습니다. 받은 초대 링크를 다시 열어 로그인해 주세요.
        </p>
      )}
      <AuthForm action={action} submitLabel="고객 포털 로그인" pendingLabel="로그인 중…">
        {invite && <input type="hidden" name="token" value={invite} />}
        <EmailField label="이메일" />
        <PasswordField name="password" label="비밀번호" autoComplete="current-password" />
      </AuthForm>
    </>
  );
}
