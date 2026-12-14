import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AuthHtmlDark } from "../auth-html-dark";
import { BusinessInfoFooter } from "../business-info-footer";
import { LegalFooter } from "../legal-footer";
import { FOOTER, PROGRESS_NAV } from "./brand-copy";
import s from "./nadaum.module.css";

/** FLOW-B-FE-01 /works 공용 틀: 홈과 같은 머리글(로고 → 홈, 작업물·진행 조회·상담하기), 본문, 홈과 같은 바탕 */
export function WorksShell({ children }: { children: ReactNode }) {
  return (
    <div className={s.root}>
      <AuthHtmlDark />
      <a href="#main" className={s.skip}>
        본문으로 건너뛰기
      </a>
      <header className={s.header}>
        <div className={`${s.container} ${s.headerInner}`}>
          <Link href="/" className={s.brandLogo} aria-label="NADAUM 홈으로">
            <Image src="/brand/nadaum/nadaum-logo.svg" alt="NADAUM" width={127} height={24} unoptimized loading="eager" className={s.logoImg} />
          </Link>
          <nav className={s.nav} aria-label="주 메뉴">
            <Link href="/works" className={s.navLink}>
              작업물
            </Link>
            <Link href={PROGRESS_NAV.href} prefetch={false} className={s.navLink}>
              {PROGRESS_NAV.label}
            </Link>
            <Link href="/#contact" className={`${s.btn} ${s.btnPrimary}`}>
              상담하기
            </Link>
          </nav>
        </div>
      </header>
      <main id="main" className={s.container}>
        {children}
      </main>
      <footer className={s.footer}>
        <div className={`${s.container} ${s.footerInner}`}>
          <span>{FOOTER.copyright}</span>
          <div className={s.footerEnd}>
            <LegalFooter />
          </div>
          <BusinessInfoFooter />
        </div>
      </footer>
    </div>
  );
}
