import type { Metadata } from "next";
import { Suspense } from "react";
import { clientForgotPasswordAction } from "@/features/client-accounts/auth-actions";
import { ClientForgot, ClientForgotSent } from "../../../_components/client-recovery";
import { ClientShell } from "../../../_components/client-shell";

/** FLOW-D-CLIENT-RESET-01 고객 비밀번호 찾기(업무용 /forgot-password 와 따로) */
export const metadata: Metadata = { title: "고객 비밀번호 찾기 | NADAUM", robots: { index: false, follow: false } };

export default function ClientForgotPage({ searchParams }: PageProps<"/my/forgot-password">) {
  return (
    <ClientShell>
      <Suspense fallback={null}>
        <Forgot searchParams={searchParams} />
      </Suspense>
    </ClientShell>
  );
}

async function Forgot({ searchParams }: Pick<PageProps<"/my/forgot-password">, "searchParams">) {
  return (await searchParams).sent === "1" ? <ClientForgotSent /> : <ClientForgot action={clientForgotPasswordAction} />;
}
