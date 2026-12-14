import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AUTH_NAV, CTA, FOOTER, NAV, PROGRESS, PROGRESS_NAV } from "./brand-copy";
import type { CaseConsentActions } from "./case-consent";
import { ProgressView, type ProgressFileLink, type ProgressLookup } from "./progress-view";
import s from "./nadaum.module.css";
import p from "./progress.module.css";

/**
 * 고객 진행 조회 화면(/progress, CLIENT-PROGRESS-FRONT-01) — 1안 글래스 타임라인 카드(주인님 2026-12-01 13:10 확정).
 * 머리글은 공개 홈과 같은 주 메뉴(작업물·컬렉션·자주 묻는 질문은 첫 화면 구역으로, 「진행 조회」는 지금 화면 표시).
 * 로그인 없이 열리고(proxy 공개 경로), 검색에는 나오지 않는다(noindex).
 */
export function ProgressScreen({ lookup, fileLink, consent, legal, business }: { lookup?: ProgressLookup; fileLink?: ProgressFileLink; consent?: CaseConsentActions; legal?: ReactNode; business?: ReactNode }) {
  const homeHref = (h: string) => `/${h}`;
  return (
    <div className={`${s.root} ${p.screen}`}>
      <a href="#main" className={s.skip}>
        본문으로 건너뛰기
      </a>
      <header className={s.header}>
        <div className={`${s.container} ${s.headerInner}`}>
          <Link href="/" prefetch={false} className={s.brandLogo} aria-label={PROGRESS.backHome}>
            <Image src="/brand/nadaum/nadaum-logo.svg" alt="NADAUM" width={127} height={24} unoptimized loading="eager" className={s.logoImg} />
          </Link>
          <nav className={s.nav} aria-label="주 메뉴">
            {NAV.map((n) => (
              <Link key={n.href} href={homeHref(n.href)} prefetch={false} className={`${s.navLink} ${s.navWide}`}>
                {n.label}
              </Link>
            ))}
            <Link href={PROGRESS_NAV.href} prefetch={false} className={`${s.navLink} ${s.navWide} ${p.navActive}`} aria-current="page">
              {PROGRESS_NAV.label}
            </Link>
            <details className={s.navMenu}>
              <summary className={s.navMenuBtn}>메뉴</summary>
              <ul className={s.navMenuList}>
                {NAV.map((n) => (
                  <li key={n.href}>
                    <Link href={homeHref(n.href)} prefetch={false} className={s.navLink}>
                      {n.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link href={PROGRESS_NAV.href} prefetch={false} className={`${s.navLink} ${p.navActive}`} aria-current="page">
                    {PROGRESS_NAV.label}
                  </Link>
                </li>
                <li className={s.navMenuAuth}>
                  <Link href={AUTH_NAV.href} prefetch={false} className={s.navLink}>
                    {AUTH_NAV.label}
                  </Link>
                </li>
              </ul>
            </details>
            <Link href="/#contact" prefetch={false} className={`${s.btn} ${s.btnPrimary}`}>
              {CTA.contact}
            </Link>
            <Link href={AUTH_NAV.href} prefetch={false} className={`${s.navLink} ${s.navAuth} ${s.navWide}`}>
              {AUTH_NAV.label}
            </Link>
          </nav>
        </div>
      </header>
      <main id="main" className={`${s.container} ${p.main}`}>
        <ProgressView lookup={lookup} fileLink={fileLink} consent={consent} />
      </main>
      <footer className={s.footer}>
        <div className={`${s.container} ${s.footerInner}`}>
          <span>{FOOTER.copyright}</span>
          {legal}
          <Link href="/" prefetch={false} className={s.footerLogin}>
            {PROGRESS.backHome}
          </Link>
          {business}
        </div>
      </footer>
    </div>
  );
}
