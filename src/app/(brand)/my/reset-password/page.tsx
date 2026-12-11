import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { clientResetPasswordAction } from "@/features/client-accounts/auth-actions";
import { clientSessionEmail, myClientAccount } from "@/features/client-accounts/server";
import { ClientReset } from "../../../_components/client-recovery";
import { ClientShell } from "../../../_components/client-shell";

/** FLOW-D-CLIENT-RESET-01 고객 새 비밀번호. 재설정 메일 링크(/auth/callback)로 로그인된 고객만 연다 */
export const metadata: Metadata = { title: "고객 새 비밀번호 | NADAUM", robots: { index: false, follow: false } };

export default function ClientResetPage() {
  return (
    <ClientShell>
      <Suspense fallback={null}>
        <Reset />
      </Suspense>
    </ClientShell>
  );
}

async function Reset() {
  const email = await clientSessionEmail();
  const me = email ? await myClientAccount() : null;
  if (!email || !me?.client || me.suspended) redirect("/my/login");
  return <ClientReset email={email} action={clientResetPasswordAction} />;
}
