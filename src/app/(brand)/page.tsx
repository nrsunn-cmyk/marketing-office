import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { BRAND_INDEXABLE, BRAND_META, SITE_VERIFICATION } from "../_components/nadaum-brand/brand-copy";
import { brandRobots } from "../_components/nadaum-brand/brand-seo";
import { AuthHtmlDark } from "../_components/auth-html-dark";
import { BusinessInfoFooter } from "../_components/business-info-footer";
import { LegalFooter } from "../_components/legal-footer";
import { ContactForm, ContactPending } from "../_components/nadaum-brand/brand-contact";
import { FooterPhone, FooterPhonePending, NadaumHome } from "../_components/nadaum-brand/nadaum-home";
import { cachedLegalDocs } from "@/features/legal/public";
import { getPublicInquiryIntake } from "@/features/public-inquiries/server";
import { railItems } from "../_components/nadaum-brand/portfolio-data";
import { cachedPublicCases } from "../_components/nadaum-brand/works-data";
import { submitNadaumInquiry } from "./actions";

/**
 * 공개 첫 화면(/): 나다움브랜드 홍보 화면(NADAUM-BRAND-FRONT-01, 미리보기 후보).
 * (brand) 묶음 폴더: 주소는 그대로 / 이고, 이 폴더의 icon.svg(나다움 파비콘)가 / 에만 붙는다(로그인·업무실·관리자는 루트 icon.svg 그대로).
 * 기존 마케팅 업무실 소개(_components/landing-page.tsx)는 지우지 않고 보존한다 — 되돌릴 때는 LandingPage 연결만 복구.
 * 상담 접수는 서버 동작 submitNadaumInquiry(actions.ts → Backend 계약 함수)로 연결한다. 저장 확인 때만 성공.
 * 검색 노출(robots): BRAND_INDEXABLE 이 false 면 루트 설정(noindex)을 그대로 따르고, true 면 이 페이지만 index 로 덮어쓴다
 * (Next 메타데이터는 얕게 합쳐져 뒤 구간의 robots 가 앞 구간 값을 통째로 바꾼다). 공유 이미지(opengraph-image)는 이 폴더에 있어 / 에만 붙는다.
 */
export const metadata: Metadata = {
  title: BRAND_META.title,
  description: BRAND_META.description,
  openGraph: { title: BRAND_META.title, description: BRAND_META.description, locale: "ko_KR", type: "website" },
  // 같은 화면이 vercel.app 주소로도 열리므로 대표 주소(metadataBase)를 알려 검색 중복을 막는다
  alternates: { canonical: "/" },
  verification: SITE_VERIFICATION,
  ...brandRobots(BRAND_INDEXABLE),
};

export default async function HomePage() {
  // FLOW-B-FE-01: 작업물 레일 = 공개 동의된 실제 사례(앞, 몇 분 캐시) + 콘셉트 7개. 못 읽으면 콘셉트만
  const works = railItems(await cachedPublicCases());
  // NADAUM-BRAND-CONNECT-01: 접수 서버 연결(Backend 51913d4). 서명 키가 없으면 서버가 unavailable 로 답한다(가짜 성공 없음)
  // ADMIN-BATCH1 ⑤: 관리자 접수 켜기·끄기는 요청마다 읽으므로 상담 구역만 Suspense 안에서 읽는다(cacheComponents: 나머지는 정적 셸).
  // 기다리는 동안은 입력 칸 없는 '불러오는 중' 자리(폼이 바뀌며 입력이 사라지거나 꺼진 폼이 잠깐 보이지 않게, QA-ADMIN-BATCH1 O1)
  // HOME-EDGE-DARK-01(주인님 11진행): 화면 밖 바탕도 홈과 같은 #07050e(루트 AuthRootTheme 가 / 를 on 으로 둔다)
  return (
    <>
      <AuthHtmlDark />
      <NadaumHome
        works={works}
        legal={<LegalFooter />}
        business={<BusinessInfoFooter />}
        submit={submitNadaumInquiry}
        contact={
          <Suspense fallback={<ContactPending />}>
            <IntakeAwareContact />
          </Suspense>
        }
        phoneSlot={
          <Suspense fallback={<FooterPhonePending />}>
            <IntakePhone />
          </Suspense>
        }
      />
    </>
  );
}

/** 한 요청 안에서 접수 상태를 한 번만 읽는다(상담 폼·푸터 전화가 함께 쓴다) */
const readIntake = cache(getPublicInquiryIntake);

/** 접수 상태를 읽어 상담 폼에 넘긴다(읽기 실패는 켜짐으로 본다) */
async function IntakeAwareContact() {
  const intake = await readIntake();
  // 문안을 못 읽어도 상담 폼은 살린다(요청마다 그리는 구역이라 링크 없는 화면이 굳지 않는다)
  const legal = await cachedLegalDocs().catch(() => ({ privacy: null }));
  return <ContactForm submit={submitNadaumInquiry} intake={intake} privacyLink={!!legal.privacy} />;
}

/** 푸터 대표 전화: 관리자 설정 「대표 전화번호」, 비었거나 읽기 실패면 기본값(BRAND-PHONE-01) */
async function IntakePhone() {
  const intake = await readIntake();
  return <FooterPhone phone={intake.fallbackPhone} />;
}
