import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { CaseCategory, PublicCase } from "@/features/showcase/contract";
import { getPublicCase, listPublicCases } from "@/features/showcase/server";

/**
 * FLOW-B-FE-01 공개 사례 읽기(홈 레일·/works). 쿠키 없는 익명 읽기라 몇 분 캐시한다(Backend 제안 5분, cacheLife 'minutes').
 * 못 읽으면 null → 화면은 콘셉트 시안만(가짜 실적 금지, 4초 넘으면 서버 함수가 끊는다).
 * 공개·내림·수정·고객 동의·철회 뒤에는 서버 동작이 updateTag(PUBLIC_CASES_TAG)로 바로 지운다(철회는 즉시 비공개여야 함).
 */
export const PUBLIC_CASES_TAG = "public-cases";
export async function cachedPublicCases(category?: CaseCategory): Promise<PublicCase[] | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(PUBLIC_CASES_TAG);
  const r = await listPublicCases({ ...(category ? { category } : {}), limit: 24 });
  return r.ok ? r.data : null;
}

/** 상세 1건. 없거나 내려갔으면 null(화면 404), 못 읽으면 'error' */
export async function cachedPublicCase(slug: string): Promise<PublicCase | null | "error"> {
  "use cache";
  cacheLife("minutes");
  cacheTag(PUBLIC_CASES_TAG);
  const r = await getPublicCase(slug);
  return r.ok ? r.data : "error";
}
