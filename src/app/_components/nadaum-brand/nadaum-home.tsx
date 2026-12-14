import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AUTH_NAV, BRAND_PHONE, COLLECTION, CTA, EDITORIAL, FAQ, FOOTER, HERO, NAV, PROGRESS_NAV, SHOW_FOOTER_WORKSPACE_LOGIN, WORKS, WORK_STATUS_LABEL } from "./brand-copy";
import { ContactForm } from "./brand-contact";
import { FaqAccordion } from "./brand-faq";
import { PortfolioWorks } from "./brand-works";
import { PORTFOLIO_ITEMS, type PortfolioItem } from "./portfolio-data";
import { footerPhone, type ContactIntake, type ContactSubmit } from "./contact-model";
import s from "./nadaum.module.css";

/**
 * 나다움브랜드 공개 홍보 화면(/). MAIN-CINEMA-V3-FRONT-01: 주인님 확정 v3 1안 일렉트릭 퍼플 시네마틱
 * (AGY Design/nadaum-ui-20261130-hitech/MAIN-CINEMA-V3-HANDOFF.md, 기준 시안 cinema-3concepts-v3.html data-theme v1).
 * 순서: 헤더 → 풀블리드 히어로 → 에디토리얼 바 → 작업물 카드 레일(#works) → 컬렉션 밴드 → FAQ → 상담 → 푸터.
 * 색·간격은 이 화면 안(.root)에만 둔다(업무실·관리자 화면에 번지지 않음).
 * 지키는 계약: 상담 7종·개인정보 고지·로그인·가입 단일 메뉴(/login)·noindex·콘셉트 시안 배지(실제 사례 0건).
 */
/**
 * contact: 상담 구역을 통째로 바꿔 끼울 때(공개 / 는 접수 상태를 Suspense 안에서 읽는다, ADMIN-BATCH1 ⑤)
 * phone: 관리자 설정 「대표 전화번호」(BRAND-PHONE-01). 없거나 전화 모양이 아니면 BRAND_PHONE 기본값
 * phoneSlot: 푸터 전화 자리를 통째로 바꿔 끼울 때(공개 / 는 관리자 값을 Suspense 안에서 읽는다)
 * works: 작업물 레일 카드(FLOW-B-FE-01: 공개 / 는 DB 실제 사례 + 콘셉트, 없으면 콘셉트 7개)
 */
export function NadaumHome({
  submit,
  intake,
  contact,
  phone,
  phoneSlot,
  legal,
  business,
  works = PORTFOLIO_ITEMS,
}: {
  submit?: ContactSubmit;
  intake?: ContactIntake;
  contact?: ReactNode;
  phone?: string | null;
  phoneSlot?: ReactNode;
  /** 푸터의 약관·처리방침 링크 자리 */
  legal?: ReactNode;
  /** 바닥글 끝 사업자 정보(BUSINESS-INFO-ADMIN-01). 서버 부품이라 페이지가 넘긴다 */
  business?: ReactNode;
  works?: readonly PortfolioItem[];
}) {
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
            <Link href={PROGRESS_NAV.href} prefetch={false} className={`${s.navLink} ${s.navWide}`}>
              {PROGRESS_NAV.label}
            </Link>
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
                <li>
                  <Link href={PROGRESS_NAV.href} prefetch={false} className={s.navLink}>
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
            <a href="#contact" className={`${s.btn} ${s.btnPrimary}`}>
              {CTA.contact}
            </a>
            <Link href={AUTH_NAV.href} prefetch={false} className={`${s.navLink} ${s.navAuth} ${s.navWide}`}>
              {AUTH_NAV.label}
            </Link>
          </nav>
        </div>
      </header>

      <main id="main">
        {/* 01 HERO — v3 1안 풀블리드 시네마틱(사진은 장식, 글이 먼저 읽힌다) */}
        <section id="top" className={s.heroSection} aria-labelledby="hero-title">
          <div className={s.container}>
            <div className={s.hero}>
              <Image
                src="/brand/nadaum/cinema/v3-1-violet-atelier.jpg"
                alt=""
                width={1376}
                height={768}
                unoptimized
                loading="eager"
                fetchPriority="high"
                className={s.heroImg}
              />
              <span className={s.heroScrim} aria-hidden="true" />
              <span className={s.heroTint} aria-hidden="true" />
              <span className={s.heroBadge}>{HERO.badge}</span>
              <div className={s.heroContent}>
                <span className={s.kicker}>{HERO.eyebrow}</span>
                <h1 id="hero-title" className={s.heroTitle}>
                  {HERO.titleLines[0]}
                  <br />
                  {HERO.titleLines[1]}
                </h1>
                <p className={s.heroLead}>{HERO.desc}</p>
                <div className={s.ctaRow}>
                  <a href="#contact" className={`${s.btn} ${s.btnPrimary}`}>
                    {CTA.contact}
                  </a>
                  <a href="#works" className={`${s.btn} ${s.btnOutline}`}>
                    {CTA.works}
                  </a>
                </div>
              </div>
            </div>

            {/* 02 에디토리얼 디바이더 바 */}
            <p className={s.strip}>
              <span className={s.stripLeft}>{EDITORIAL.left}</span>
              <span className={s.stripMid}>{EDITORIAL.mid}</span>
              <span className={s.stripRight}>{EDITORIAL.right}</span>
            </p>
          </div>
        </section>

        {/* 03 WORKS — 서비스 7종 콘셉트 시안 카드 레일. 공개 허락된 사례·시안이 없으면 '프로젝트 준비 중'(지어낸 사례 없음) */}
        <section id="works" className={s.section} aria-labelledby="works-title">
          <div className={s.container}>
            <div className={s.railHead}>
              <div>
                <span className={s.railEyebrow}>{WORKS.eyebrow}</span>
                <h2 id="works-title" className={s.secTitle}>
                  {WORKS.title}
                </h2>
                <p className={s.railDesc}>{WORKS.desc}</p>
              </div>
              <a href="#collection" className={s.railLink}>
                {WORKS.collectionLink}
                <span aria-hidden="true"> ↗</span>
              </a>
            </div>
            {works.length > 0 ? (
              <PortfolioWorks items={works} />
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

        {/* 04 COLLECTION — 2열(제목·상담 / 1:1 커버 3장), 모바일 1열 */}
        <section id="collection" className={s.section} aria-labelledby="collection-title">
          <div className={s.container}>
            <div className={s.collection}>
              <div className={s.collectionCopy}>
                <span className={s.railEyebrowAccent}>{COLLECTION.eyebrow}</span>
                <h2 id="collection-title" className={s.collectionTitle}>
                  {COLLECTION.title}
                </h2>
                <p className={s.railDesc}>{COLLECTION.desc}</p>
                <a href="#contact" className={`${s.btn} ${s.btnPrimary}`}>
                  {CTA.contact}
                </a>
              </div>
              <ul className={s.coverGrid}>
                {COLLECTION.covers.map((c) => (
                  <li key={c.name} className={s.cover}>
                    <Image src={c.src} alt={c.alt} width={800} height={800} unoptimized className={s.coverImg} />
                    <span className={s.coverCap}>
                      <span className={s.coverKicker}>{c.kicker}</span>
                      {c.name}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* 05 FAQ */}
        <section id="faq" className={s.section} aria-labelledby="faq-title">
          {/* 넓은 화면에서 제목·목록을 860px 가운데 열로 묶는다(HOME-CENTER-COL-01, AGY msg_c070015ffcfb) */}
          <div className={`${s.container} ${s.centerCol}`}>
            <div className={s.secHead}>
              <h2 id="faq-title" className={s.secTitle}>
                {FAQ.title}
              </h2>
            </div>
            <FaqAccordion />
          </div>
        </section>

        {/* 06 CONTACT */}
        <section id="contact" className={s.section} aria-labelledby="contact-title">
          <div className={`${s.container} ${s.centerCol}`}>
            {contact ?? <ContactForm submit={submit} intake={intake} />}
          </div>
        </section>
      </main>

      {/* 07 FOOTER — 주소·임의 이메일 없음, 대표 전화는 전화 걸기 링크(BRAND-PHONE-01) */}
      <footer className={s.footer}>
        <div className={`${s.container} ${s.footerInner}`}>
          <div className={s.footerBrand}>
            <Image src="/brand/nadaum/nadaum-logo.svg" alt="" width={106} height={20} unoptimized className={s.footerLogo} />
            <span>{FOOTER.name}</span>
            {phoneSlot ?? <FooterPhone phone={phone} />}
          </div>
          <div className={s.footerEnd}>
            <span>{FOOTER.copyright}</span>
            {legal}
            {/* 고객 진행 조회(CLIENT-PROGRESS-FRONT-01). 머리글 메뉴 자리는 AGY P3 시안에서 정한다 */}
            <Link href={FOOTER.progressHref} prefetch={false} className={s.footerLogin}>
              {FOOTER.progress}
            </Link>
            {/* 업무실 진입은 머리글이 아니라 푸터 보조 링크 하나로(AGY PRIVACY-CONSENT-SPEC-01 2절) */}
            {SHOW_FOOTER_WORKSPACE_LOGIN && (
              <Link href={FOOTER.loginHref} prefetch={false} className={s.footerLogin}>
                {FOOTER.login}
              </Link>
            )}
          </div>
          {business}
        </div>
      </footer>
    </div>
  );
}

/**
 * 푸터 대표 전화(BRAND-PHONE-01). 관리자 설정 「대표 전화번호」(public_inquiry_settings.fallback_phone)가 전화 모양이면 그 값,
 * 없으면 BRAND_PHONE(010-8927-7081). 접수를 껐을 때 안내하는 번호와 같은 값이다.
 */
export function FooterPhone({ phone }: { phone?: string | null }) {
  const tel = footerPhone(phone, BRAND_PHONE);
  return (
    <span>
      {FOOTER.phoneLabel}:{" "}
      <a href={tel.href} className={s.footerPhone} data-footer-phone="">
        {tel.value}
      </a>
    </span>
  );
}

/**
 * 관리자 값을 읽는 동안의 푸터 전화 자리(Tester QA-SEO-10-PREP-01 6절 관찰). 번호를 미리 싣지 않는다:
 * 관리자 번호가 기본값과 다를 때 잠깐 다른 번호가 보이거나, 스크립트를 돌리지 않는 로봇이 기본 번호를 읽지 않게.
 * 자리 폭은 번호와 비슷하게 잡아 화면이 흔들리지 않게 한다.
 */
export function FooterPhonePending() {
  return (
    <span aria-busy="true">
      {FOOTER.phoneLabel}: <span className={s.footerPhonePending} aria-hidden="true" />
    </span>
  );
}
