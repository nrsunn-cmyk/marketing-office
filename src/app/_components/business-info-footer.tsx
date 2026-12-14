import { cacheLife, cacheTag } from "next/cache";
import { Suspense } from "react";
import { BUSINESS_INFO_TAG, getPublicBusinessInfo, type PublicBusinessInfo } from "@/features/business-info/server";
import { HideOnError } from "./hide-on-error";
import l from "./legal.module.css";

/**
 * BUSINESS-INFO-ADMIN-01 공개 바닥글 「사업자 정보」(AGY FOOTER-PROVIDER-HANDOFF).
 * 공개 홈·작업물(처리방침·약관 포함)·진행 조회 바닥글 끝에 둔다. 고객 로그인·가입 바닥글에는 두지 않는다.
 * 관리자가 공개를 켜기 전(null)에는 그리지 않고, 읽기 실패는 숨긴다(빈 값을 캐시에 굳히지 않는다).
 */
export function BusinessInfoFooter() {
  return (
    <HideOnError>
      <Suspense>
        <Block />
      </Suspense>
    </HideOnError>
  );
}

async function Block() {
  const info = await cachedBusinessInfo();
  return info ? <BusinessInfoView info={info} /> : null;
}

/** 공개 사례처럼 몇 분 캐시하고, 관리자가 저장하면 바로 지운다(updateTag) */
async function cachedBusinessInfo(): Promise<PublicBusinessInfo | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(BUSINESS_INFO_TAG);
  const r = await getPublicBusinessInfo();
  if (!r.ok) {
    // legal/public.ts 와 같은 규칙: DB 없는 로컬·시험 빌드만 숨김으로 보고, 그 밖은 던져 앞 화면을 남긴다
    if (process.env.NEXT_PHASE === "phase-production-build" && process.env.VERCEL !== "1") return null;
    throw new Error("BUSINESS_INFO_READ_FAILED");
  }
  return r.data;
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <span className={l.bizItem}>
      {label} <bdi>{value}</bdi>
    </span>
  );
}

/** 데스크톱: 상호·대표자·등록번호 / 주소 / 연락처 3줄. 모바일: 항목마다 한 줄. 빈 연락처는 라벨째 생략 */
export function BusinessInfoView({ info }: { info: PublicBusinessInfo }) {
  const contact = [info.phone && <Item key="p" label="문의 전화" value={info.phone} />, info.email && <Item key="e" label="문의 이메일" value={info.email} />].filter(Boolean);
  return (
    <section className={l.biz} aria-label="사업자 정보">
      <h2 className={l.bizTitle}>사업자 정보</h2>
      <p className={l.bizLine}>
        <Item label="상호" value={info.companyName} />
        <Item label="대표자" value={info.ceoName} />
        <Item label="사업자등록번호" value={info.businessNumber} />
      </p>
      <p className={l.bizLine}>
        <Item label="사업장 주소" value={info.address} />
      </p>
      {contact.length > 0 && <p className={l.bizLine}>{contact}</p>}
    </section>
  );
}
