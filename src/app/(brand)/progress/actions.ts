"use server";

import { lookupProgressFromRequest, progressFileLinkFromRequest, type ProgressFileLinkResult, type ProgressLookupResult } from "@/features/client-progress/server";

/**
 * CLIENT-PROGRESS-FRONT-01: 고객 진행 조회(/progress) → Backend 계약 함수(d326f90) 연결.
 * 입력 확인·서명·잠금·IP 처리는 모두 계약 함수 안에서 한다. 입력값은 기록하지 않는다.
 */
export async function lookupProgressAction(refCode: string, last4: string): Promise<ProgressLookupResult> {
  return lookupProgressFromRequest(typeof refCode === "string" ? refCode : "", typeof last4 === "string" ? last4 : "");
}

/**
 * 고객 공개 자료 파일 받기(P5, Backend 95839ba). 누를 때마다 접수번호·뒤 4자리·자료 id 로 5분짜리 받기 링크를 새로 받는다.
 * 확인·잠금·서명은 계약 함수 안에서 한다.
 */
export async function progressFileAction(refCode: string, last4: string, itemId: string): Promise<ProgressFileLinkResult> {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return progressFileLinkFromRequest(s(refCode), s(last4), s(itemId));
}
