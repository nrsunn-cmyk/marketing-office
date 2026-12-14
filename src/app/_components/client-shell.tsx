import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AuthHtmlDark } from "./auth-html-dark";
import a from "./auth.module.css";
import { LegalFooter } from "./legal-footer";
import l from "./legal.module.css";
import s from "./client-shell.module.css";

/** FLOW-D D2 고객 전용 화면 틀(초대 가입·로그인). 업무 로그인과 같은 퍼플 카드, 머리글만 고객용(AGY flow-d-client-invite 1안) */
export function ClientShell({ children }: { children: ReactNode }) {
  return (
    <div className={a.screen} data-theme="dark">
      <AuthHtmlDark />
      <header className={a.header}>
        <div className={a.headerInner}>
          <Link href="/" className={a.brand} aria-label="NADAUM 홈으로">
            <Image src="/brand/nadaum/nadaum-logo.svg" alt="NADAUM" width={127} height={24} unoptimized loading="eager" />
          </Link>
          <Link href="/progress" prefetch={false} className={a.back}>
            접수번호로 조회
          </Link>
        </div>
      </header>
      <main className={a.container}>{children}</main>
      <footer className={l.clientFoot}>
        <LegalFooter />
      </footer>
    </div>
  );
}

/** 제목·안내와 카드 하나 */
export function ClientCard({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <>
      <p className={a.eyebrow}>NADAUM 고객 포털</p>
      <h1 className={`${a.title} ${s.title}`}>{title}</h1>
      <p className={`${a.subtitle} ${s.lead}`}>{lead}</p>
      <div className={`${a.card} ${s.card}`}>{children}</div>
    </>
  );
}
