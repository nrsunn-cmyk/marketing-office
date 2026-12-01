"use server";

import { lookupProgressFromRequest, type ProgressLookupResult } from "@/features/client-progress/server";

/**
 * CLIENT-PROGRESS-FRONT-01: 고객 진행 조회(/progress) → Backend 계약 함수(d326f90) 연결.
 * 입력 확인·서명·잠금·IP 처리는 모두 계약 함수 안에서 한다. 입력값은 기록하지 않는다.
 */
export async function lookupProgressAction(refCode: string, last4: string): Promise<ProgressLookupResult> {
  return lookupProgressFromRequest(typeof refCode === "string" ? refCode : "", typeof last4 === "string" ? last4 : "");
}
