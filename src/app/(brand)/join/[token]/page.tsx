import type { Metadata } from "next";
import { Suspense } from "react";
import { clientAcceptInviteAction, clientSignOutAction, clientSignupAction } from "@/features/client-accounts/auth-actions";
import { checkClientInvite, clientConsentTexts, clientSessionEmail } from "@/features/client-accounts/server";
import { cachedLegalDocs } from "@/features/legal/public";
import { ClientJoin, ClientJoinSent, ClientJoinUnknown } from "../../../_components/client-join";
import { ClientShell } from "../../../_components/client-shell";

/** FLOW-D D2 고객 초대 가입. 주소에 토큰이 있어 다른 사이트로 주소를 넘기지 않고(referrer) 검색에도 싣지 않는다 */
export const metadata: Metadata = { title: "고객 초대 가입 | NADAUM", robots: { index: false, follow: false }, referrer: "same-origin" };

export default function JoinPage({ params, searchParams }: PageProps<"/join/[token]">) {
  return (
    <ClientShell>
      <Suspense fallback={<p role="status">초대를 확인하는 중…</p>}>
        <Join params={params} searchParams={searchParams} />
      </Suspense>
    </ClientShell>
  );
}

async function Join({ params, searchParams }: Pick<PageProps<"/join/[token]">, "params" | "searchParams">) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  if (sp.sent === "1") return <ClientJoinSent />;
  if (sp.sent === "unknown") return <ClientJoinUnknown token={token} />;
  // 링크를 연 것만으로 초대를 쓰지 않는다: 확인만 하고, 수락은 폼을 보낼 때만(틀린 계정 5번이면 초대가 닫힌다)
  const [invite, consent, sessionEmail, docs] = await Promise.all([checkClientInvite(token), clientConsentTexts(), clientSessionEmail(), cachedLegalDocs().catch(() => ({ privacy: null, terms: null }))]);
  return (
    <ClientJoin
      token={token}
      invite={invite}
      consent={consent}
      legal={(["terms", "privacy"] as const).filter((k) => docs[k])}
      sessionEmail={sessionEmail}
      signupAction={clientSignupAction}
      acceptAction={clientAcceptInviteAction}
      signOutAction={clientSignOutAction}
    />
  );
}
