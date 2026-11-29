import Image from "next/image";
import Link from "next/link";
import { AUTH_NAV, CTA, FAQ, FOOTER, HERO, HOOK, NAV, SERVICES, SHOW_FOOTER_WORKSPACE_LOGIN, STATEMENT, WORKS, WORK_STATUS_LABEL } from "./brand-copy";
import { ContactForm, PresetLink } from "./brand-contact";
import { FaqAccordion } from "./brand-faq";
import { PortfolioWorks } from "./brand-works";
import { PORTFOLIO_ITEMS } from "./portfolio-data";
import type { ContactSubmit } from "./contact-model";
import s from "./nadaum.module.css";

/**
 * NADAUM-BRAND-FRONT-01 나다움브랜드 공개 홍보 화면(/). 배치는 3안 스페이셜 벤토(NADAUM-BRAND-CONCEPT3-FRONT-01, CONCEPT-3-FINAL-SPEC 4~9).
 * 기획서(DOCX) 3절 순서: 헤더 → 첫 화면 → 서비스 → 후킹 → 작업물 → 브랜드 한 줄 → FAQ → 상담 → 푸터.
 * 색·간격은 AGY tokens-nadaum-brand.css 를 이 화면 안(.root)에만 둔다(업무실·관리자 화면에 번지지 않음).
 * 기존 마케팅 업무실 소개(landing-page.tsx)는 그대로 보존하고, / 연결만 이 화면으로 바꾼다.
 */
export function NadaumHome({ submit }: { submit?: ContactSubmit }) {
  return (
    <div className={s.root}>
      <a href="#main" className={s.skip}>
        본문으로 건너뛰기
      </a>
      <header className={s.header}>
        <div className={`${s.container} ${s.headerInner}`}>
          <a href="#top" className={s.brandLogo} aria-label="NADAUM 맨 위로">
            <Image src="/brand/nadaum/nadaum-logo.svg" alt="NADAUM" width={127} height={24} unoptimized loading="eager" className={s.logoImg} />
          </a>
          <nav className={s.nav} aria-label="주 메뉴">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className={`${s.navLink} ${s.navWide}`}>
                {n.label}
              </a>
            ))}
            {/* 모바일: 로고와 '상담하기'를 먼저, 나머지 이동(로그인·가입 포함)은 간결한 메뉴로 */}
            <details className={s.navMenu}>
              <summary className={s.navMenuBtn}>메뉴</summary>
              <ul className={s.navMenuList}>
                {NAV.map((n) => (
                  <li key={n.href}>
                    <a href={n.href} className={s.navLink}>
                      {n.label}
                    </a>
                  </li>
                ))}
                {/* 로그인·가입은 목록 맨 뒤 묶음(구분선) */}
                {AUTH_NAV.map((n, i) => (
                  <li key={n.href} className={i === 0 ? s.navMenuAuthFirst : undefined}>
                    <Link href={n.href} prefetch={false} className={s.navLink}>
                      {n.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
            <a href="#contact" className={`${s.btn} ${s.btnPrimary}`}>
              {CTA.contact}
            </a>
            {/* 데스크톱: 상담하기 다음 맨 뒤 묶음(테두리 알약 모양은 73b6291 그대로). 모바일에서는 위 메뉴 안으로 들어간다 */}
            <span className={`${s.navAuthGroup} ${s.navWide}`} data-nav-auth="">
              {AUTH_NAV.map((n) => (
                <Link key={n.href} href={n.href} prefetch={false} className={`${s.navLink} ${s.navAuth}`}>
                  {n.label}
                </Link>
              ))}
            </span>
          </nav>
        </div>
      </header>

      <main id="main">
        {/* SECTION 01 HERO */}
        <section id="top" className={s.section} aria-labelledby="hero-title">
          <div className={s.container}>
            {/* 3안 스페이셜 벤토: 글 타일 + 비주얼 타일(모바일은 글이 먼저) */}
            <div className={s.heroBento}>
              <div className={s.heroText}>
                <span className={s.eyebrow}>{HERO.eyebrow}</span>
                <h1 id="hero-title" className={s.heroTitle}>
                  {HERO.titleLines[0]}
                  <br />
                  {HERO.titleLines[1]}
                </h1>
                <p className={s.lead}>{HERO.desc}</p>
                <div className={s.ctaRow}>
                  <a href="#contact" className={`${s.btn} ${s.btnPrimary}`}>
                    {CTA.contact}
                  </a>
                  <a href="#works" className={`${s.btn} ${s.btnOutline}`}>
                    {CTA.works}
                  </a>
                </div>
              </div>
              <div className={s.heroVisual} aria-hidden="true">
                {/* 1안 옵시디언 크롬 럭셔리 풀블리드 실사 히어로(AGY 제작, 워터마크 없음) */}
                <Image src="/brand/nadaum/luxury/hero-obsidian.jpg" alt="" width={1280} height={720} unoptimized loading="eager" className={s.mobius} />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 02 SERVICES */}
        <section id="services" className={s.section} aria-labelledby="services-title">
          <div className={s.container}>
            <div className={s.secHead}>
              <span className={s.eyebrow}>{SERVICES.eyebrow}</span>
              <h2 id="services-title" className={s.secTitle}>
                {SERVICES.title}
              </h2>
            </div>
            <ul className={`${s.grid3} ${s.serviceGrid}`}>
              {SERVICES.cards.map((c, i) => (
                <li key={c.title} className={i === 0 ? s.featuredItem : undefined}>
                  {/* 3안: 첫 카드(홈페이지 제작)를 넓게 강조 */}
                  <PresetLink preset={c.preset} className={`${s.card} ${s.serviceCard}${i === 0 ? ` ${s.featured}` : ""}`}>
                    <Image src={c.image} alt="" width={960} height={600} unoptimized className={s.cardImg} />
                    <h3 className={s.cardTitle}>{c.title}</h3>
                    <p className={s.cardDesc}>{c.desc}</p>
                  </PresetLink>
                </li>
              ))}
            </ul>
            <p className={s.subServices}>{SERVICES.more}</p>
          </div>
        </section>

        {/* SECTION 03 MID-PAGE HOOK — 상담 단추를 두지 않는다 */}
        <section className={s.section} aria-labelledby="hook-title">
          <div className={s.container}>
            <div className={s.banner}>
              <span className={s.eyebrow}>{HOOK.eyebrow}</span>
              <h2 id="hook-title" className={s.statementTitle}>
                {HOOK.title}
              </h2>
              <p className={`${s.lead} ${s.center}`}>{HOOK.desc}</p>
            </div>
          </div>
        </section>

        {/* SECTION 04 WORKS — 공개 허락된 사례가 없으면 '프로젝트 준비 중'(지어낸 사례 없음). 사례가 생기면 카드·상세(NADAUM-PORTFOLIO-WORKS-FRONT-01) */}
        <section id="works" className={s.section} aria-labelledby="works-title">
          <div className={s.container}>
            <div className={s.secHead}>
              <span className={s.eyebrow}>{WORKS.eyebrow}</span>
              <h2 id="works-title" className={s.secTitle}>
                {WORKS.title}
              </h2>
            </div>
            {PORTFOLIO_ITEMS.length > 0 ? (
              <PortfolioWorks items={PORTFOLIO_ITEMS} />
            ) : (
              <ul className={s.grid3}>
                {WORKS.items.map((w) => (
                  <li key={w.type} className={s.card}>
                    <div className={s.workThumb}>{WORK_STATUS_LABEL[w.status]}</div>
                    <h3 className={s.cardTitle}>{w.type}</h3>
                    <p className={s.cardDesc}>
                      <span className={s.statusTag}>{WORK_STATUS_LABEL[w.status]}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* SECTION 05 BRAND STATEMENT — 설명 없이 한 문장 */}
        <section className={s.section} aria-labelledby="statement-title">
          <div className={s.container}>
            <div className={s.banner}>
              <span className={s.eyebrow}>{STATEMENT.eyebrow}</span>
              <h2 id="statement-title" className={s.statementTitle}>
                {STATEMENT.title}
              </h2>
            </div>
          </div>
        </section>

        {/* SECTION 06 FAQ */}
        <section id="faq" className={s.section} aria-labelledby="faq-title">
          <div className={s.container}>
            <div className={s.secHead}>
              <h2 id="faq-title" className={s.secTitle}>
                {FAQ.title}
              </h2>
            </div>
            <FaqAccordion />
          </div>
        </section>

        {/* SECTION 07 CONTACT */}
        <section id="contact" className={s.section} aria-labelledby="contact-title">
          <div className={s.container}>
            <ContactForm submit={submit} />
          </div>
        </section>
      </main>

      {/* SECTION 08 FOOTER — 주소·임의 이메일 없음, 전화번호는 확정 전까지 자리 표시 */}
      <footer className={s.footer}>
        <div className={`${s.container} ${s.footerInner}`}>
          <div className={s.footerBrand}>
            <Image src="/brand/nadaum/nadaum-logo.svg" alt="" width={106} height={20} unoptimized className={s.footerLogo} />
            <span>{FOOTER.name}</span>
            <span>{FOOTER.phone}</span>
          </div>
          <div className={s.footerEnd}>
            <span>{FOOTER.copyright}</span>
            {/* 업무실 진입은 머리글이 아니라 푸터 보조 링크 하나로(AGY PRIVACY-CONSENT-SPEC-01 2절) */}
            {SHOW_FOOTER_WORKSPACE_LOGIN && (
              <Link href={FOOTER.loginHref} prefetch={false} className={s.footerLogin}>
                {FOOTER.login}
              </Link>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
