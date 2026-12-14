import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ClientLogin } from "../../../_components/client-join";
import { ClientCard, ClientShell } from "../../../_components/client-shell";
import a from "../../../_components/auth.module.css";
import s from "../../../_components/client-shell.module.css";
import { DELETE_COPY } from "../../../_components/my-delete-copy";
import { clientLoginAction } from "@/features/client-accounts/auth-actions";

/** FLOW-D D2 고객 전용 로그인(업무용 /login 과 따로). 초대 토큰이 주소에 올 수 있어 referrer 를 밖으로 넘기지 않는다 */
export const metadata: Metadata = { title: "고객 로그인 | NADAUM", robots: { index: false, follow: false }, referrer: "same-origin" };

export default function ClientLoginPage({ searchParams }: PageProps<"/my/login">) {
  return (
    <ClientShell>
      <ClientCard title="내 의뢰 진행 현황 로그인" lead="초대 링크로 만든 고객 전용 계정으로 로그인합니다. (업무·관리자 계정은 /login을 이용해 주세요)">
        <Suspense fallback={null}>
          <Login searchParams={searchParams} />
        </Suspense>
        <p className={s.hint}>
          계정 없이 바로 확인하고 싶으신가요?{" "}
          <Link href="/progress" prefetch={false} className={s.inline}>
            접수번호 + 4자리로 조회하기 →
          </Link>
        </p>
      </ClientCard>
    </ClientShell>
  );
}

async function Login({ searchParams }: Pick<PageProps<"/my/login">, "searchParams">) {
  const sp = await searchParams;
  // 토큰 형식(base64url 43자)일 때만 폼에 싣는다. 진짜인지는 서버 동작이 확인한다
  const invite = typeof sp.invite === "string" && /^[A-Za-z0-9_-]{43}$/.test(sp.invite) ? sp.invite : null;
  return (
    <>
      {sp.left === "1" && (
        <p className={a.notice} role="status">
          {DELETE_COPY.left}
        </p>
      )}
      <ClientLogin invite={invite} confirmed={sp.confirmed === "1"} action={clientLoginAction} />
    </>
  );
}
