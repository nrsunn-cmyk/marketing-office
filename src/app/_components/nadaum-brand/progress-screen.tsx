import Image from "next/image";
import Link from "next/link";
import { FOOTER, PROGRESS } from "./brand-copy";
import { ProgressView, type ProgressFileLink, type ProgressLookup } from "./progress-view";
import s from "./nadaum.module.css";
import p from "./progress.module.css";

/**
 * 고객 진행 조회 화면(/progress, CLIENT-PROGRESS-FRONT-01 = 플랜 P4).
 * 공개 홈 v3 1안 토큰(.root)을 그대로 쓴다. AGY P3 비교 시안이 확정되면 배치·문구를 그 시안에 맞춘다.
 * 로그인 없이 열리고(proxy 공개 경로), 검색에는 나오지 않는다(noindex).
 */
export function ProgressScreen({ lookup, fileLink }: { lookup?: ProgressLookup; fileLink?: ProgressFileLink }) {
  return (
    <div className={s.root}>
      <a href="#main" className={s.skip}>
        본문으로 건너뛰기
      </a>
      <header className={s.header}>
        <div className={`${s.container} ${s.headerInner}`}>
          <Link href="/" prefetch={false} className={s.brandLogo} aria-label={PROGRESS.backHome}>
            <Image src="/brand/nadaum/nadaum-logo.svg" alt="NADAUM" width={127} height={24} unoptimized loading="eager" className={s.logoImg} />
          </Link>
        </div>
      </header>
      <main id="main" className={`${s.container} ${p.main}`}>
        <div className={p.intro}>
          <span className={s.eyebrow}>{PROGRESS.eyebrow}</span>
          <h1 className={s.secTitle}>{PROGRESS.title}</h1>
          <p className={s.lead}>{PROGRESS.desc}</p>
        </div>
        <ProgressView lookup={lookup} fileLink={fileLink} />
      </main>
      <footer className={s.footer}>
        <div className={`${s.container} ${s.footerInner}`}>
          <span>{FOOTER.copyright}</span>
          <Link href="/" prefetch={false} className={s.footerLogin}>
            {PROGRESS.backHome}
          </Link>
        </div>
      </footer>
    </div>
  );
}
