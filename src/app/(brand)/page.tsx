import type { Metadata } from "next";
import { Suspense } from "react";
import { BRAND_INDEXABLE, BRAND_META } from "../_components/nadaum-brand/brand-copy";
import { brandRobots } from "../_components/nadaum-brand/brand-seo";
import { ContactForm } from "../_components/nadaum-brand/brand-contact";
import { NadaumHome } from "../_components/nadaum-brand/nadaum-home";
import { getPublicInquiryIntake } from "@/features/public-inquiries/server";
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
  ...brandRobots(BRAND_INDEXABLE),
};

export default function HomePage() {
  // NADAUM-BRAND-CONNECT-01: 접수 서버 연결(Backend 51913d4). 서명 키가 없으면 서버가 unavailable 로 답한다(가짜 성공 없음)
  // ADMIN-BATCH1 ⑤: 관리자 접수 켜기·끄기는 요청마다 읽으므로 상담 구역만 Suspense 안에서 읽는다(cacheComponents: 나머지는 정적 셸).
  // 기다리는 동안은 지금 폼 그대로 — 꺼져 있으면 안내로 바뀌고, 그사이 보낸 신청은 DB 가 같은 문구로 거절한다
  return (
    <NadaumHome
      submit={submitNadaumInquiry}
      contact={
        <Suspense fallback={<ContactForm submit={submitNadaumInquiry} />}>
          <IntakeAwareContact />
        </Suspense>
      }
    />
  );
}

/** 접수 상태를 읽어 상담 폼에 넘긴다(읽기 실패는 켜짐으로 본다) */
async function IntakeAwareContact() {
  const intake = await getPublicInquiryIntake();
  return <ContactForm submit={submitNadaumInquiry} intake={intake} />;
}
