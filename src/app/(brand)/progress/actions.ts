"use server";

import { updateTag } from "next/cache";
import { PUBLIC_CASES_TAG } from "../../_components/nadaum-brand/works-data";
import type { CaseScope } from "@/features/showcase/contract";
import { caseRequestsFromRequest, consentCaseFromRequest, withdrawCaseConsentFromRequest } from "@/features/showcase/server";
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

/**
 * FLOW-B-FE-01 결과물 공개 동의(Backend FLOW-B-IMPL-01 defcb1f). 확인·서명·잠금은 계약 함수 안에서 한다. 입력값은 기록하지 않는다.
 */
export async function caseRequestsAction(refCode: string, last4: string) {
  return caseRequestsFromRequest(refCode, last4);
}
export async function caseConsentAction(refCode: string, last4: string, requestId: string, scope: CaseScope, textVersion: string) {
  const r = await consentCaseFromRequest(refCode, last4, requestId, scope, textVersion);
  if (r.ok) updateTag(PUBLIC_CASES_TAG);
  return r;
}
export async function caseWithdrawAction(refCode: string, last4: string, consentId: string) {
  const r = await withdrawCaseConsentFromRequest(refCode, last4, consentId);
  // 철회는 즉시 비공개: 공개 캐시를 바로 지운다
  if (r.ok) updateTag(PUBLIC_CASES_TAG);
  return r;
}
