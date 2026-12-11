import Link from "next/link";
import { PASSWORD_HELP } from "@/contracts";
import { AuthForm, EmailField, NewPasswordFields, PasswordField } from "./auth-form";
import a from "./auth.module.css";
import { ClientCard } from "./client-shell";
import s from "./client-shell.module.css";
import type { LegalKind } from "./legal-docs";
import { LegalFullLink } from "./legal-links";
import type { FormState } from "./form-state";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;
export type InviteCheck = { ok: true; emailMasked: string; companyName: string } | { ok: false };
type ConsentText = { version: string; title: string; body: string };
export type ConsentTexts = { terms: ConsentText; privacy: ConsentText };

const AGREEMENTS = [
  { key: "terms", name: "agreeTerms", label: "[필수] 고객 포털 서비스 이용약관 동의" },
  { key: "privacy", name: "agreePrivacy", label: "[필수] 개인정보 수집·이용 동의 (이메일)" },
] as const;

/** 필수 동의 2종. 본문과 판은 DB 에서만 온다(여기서 법률 문구를 짓지 않는다) */
function Agreements({ consent, legal }: { consent: ConsentTexts; legal?: LegalKind[] }) {
  return AGREEMENTS.map((g) => (
    <div key={g.name} className={s.agree}>
      <input type="hidden" name={`${g.key}Version`} value={consent[g.key].version} />
      <label>
        <input type="checkbox" name={g.name} value="on" required />
        {g.label}
      </label>
      <details>
        <summary>내용 보기</summary>
        <strong>{consent[g.key].title}</strong>
        <p>{consent[g.key].body}</p>
      </details>
      {legal?.includes(g.key) && <LegalFullLink kind={g.key} />}
    </div>
  ));
}

/** /join/<토큰> 본문(FLOW-D D2, AGY 1안 화면 ②). 토큰·업체명은 글자로만 쓴다 */
export function ClientJoin({
  token,
  invite,
  consent,
  legal,
  sessionEmail,
  signupAction,
  acceptAction,
  signOutAction,
}: {
  token: string;
  invite: InviteCheck;
  /** 동의 글이 아직 없으면 null → 가입·연결 칸을 닫는다 */
  consent: ConsentTexts | null;
  /** 공개 전문 화면이 있는 문서 */
  legal?: LegalKind[];
  /** 이미 로그인했으면 그 이메일 → 가입 대신 「연결하기」 */
  sessionEmail: string | null;
  signupAction: Action;
  acceptAction: Action;
  signOutAction: () => Promise<void>;
}) {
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

  const title = `${invite.companyName} 진행 포털 초대`;
  if (!consent)
    return (
      <ClientCard title={title} lead="고객 계정 만들기를 준비하고 있습니다.">
        <p className={a.notice} role="status">
          아직 가입할 수 없습니다. 나다움에 문의하시거나, 접수번호로 진행 상황을 확인해 주세요.
        </p>
        <div className={s.buttons}>
          <Link href="/progress" prefetch={false} className={`${s.btn} ${s.primary}`}>
            접수번호 + 4자리로 조회하기
          </Link>
        </div>
      </ClientCard>
    );

  if (sessionEmail)
    return (
      <ClientCard title={title} lead={`지금 ${sessionEmail} 계정으로 로그인되어 있습니다. 초대받은 이메일(${invite.emailMasked})과 같으면 연결해 주세요.`}>
        <AuthForm action={acceptAction} submitLabel="이 계정에 의뢰 연결하기" pendingLabel="연결하는 중…">
          <input type="hidden" name="token" value={token} />
          <Agreements consent={consent} legal={legal} />
        </AuthForm>
        <form action={signOutAction} className={s.hint}>
          <p>초대받은 이메일이 아니라면 로그아웃한 뒤, 초대 링크를 다시 열어 주세요.</p>
          <button type="submit" className={s.linkButton}>
            로그아웃
          </button>
        </form>
      </ClientCard>
    );

  return (
    <ClientCard title={title} lead={`초대받은 이메일(${invite.emailMasked})과 동일한 이메일로 비밀번호를 설정해 주세요.`}>
      <AuthForm action={signupAction} submitLabel="초대 수락하고 고객 계정 만들기" pendingLabel="만드는 중…">
        <input type="hidden" name="token" value={token} />
        <EmailField label="초대받은 이메일" />
        <NewPasswordFields label="비밀번호" help={PASSWORD_HELP} />
        <Agreements consent={consent} legal={legal} />
      </AuthForm>
      <p className={s.hint}>
        이미 나다움 고객 계정이 있으신가요? 다시 가입하지 말고 로그인해 주세요. 이 초대의 동의만 확인하면 기존 계정에 연결됩니다.{" "}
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

/** 가입 요청의 답을 받지 못했을 때. 됐는지 모르므로 실패라고 하지 않고, 자동으로 다시 보내지 않는다 */
export function ClientJoinUnknown({ token }: { token: string }) {
  return (
    <ClientCard title="가입이 끝났는지 확인하지 못했습니다" lead="서버에서 답을 받지 못했습니다. 가입은 이미 됐을 수 있으니, 먼저 메일함(스팸함 포함)을 확인해 주세요.">
      <p className={a.notice} role="status">
        메일은 초대받은 이메일 주소로만 갑니다. 확인 메일이 왔다면 가장 나중에 온 메일의 링크를 누른 뒤, 받은 초대 링크를 다시 열어 로그인해 주세요. 몇 분이 지나도 메일이 없으면 초대 화면에서 초대받은 이메일이 맞는지 확인하고 같은 비밀번호로 다시 신청해 주세요. 계정이 두 개 만들어지지는 않습니다.
      </p>
      <div className={s.buttons}>
        <Link href={`/join/${encodeURIComponent(token)}`} prefetch={false} className={s.btn}>
          초대 화면 다시 열기
        </Link>
      </div>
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
        <PasswordField name="password" label="비밀번호" autoComplete="current-password" labelLink={{ href: "/my/forgot-password", text: "비밀번호 찾기" }} />
      </AuthForm>
    </>
  );
}
