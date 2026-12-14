"use server";

import { revalidatePath, updateTag } from "next/cache";
import type { FormState } from "../../_components/form-state";
import { PUBLIC_CASES_TAG } from "../../_components/nadaum-brand/works-data";
import { myCancelReview, myCaseConsent, myCaseRequests, myCaseWithdraw, myComment, myDeleteComment, myProgressFileLink, myReview, type ClientFail } from "@/features/client-accounts/server";
import type { ProgressFileLinkResult } from "@/features/client-progress/server";
import type { CaseScope } from "@/features/showcase/contract";
import type { ClientCaseFail } from "@/features/showcase/server";

/** FLOW-D /my 고객 동작. 로그인·소속·길이 확인은 모두 Backend 계약 함수와 DB 가 한다(여기서는 폼 값만 옮긴다) */
const done = (r: { ok: true } | ClientFail, message: string): FormState => {
  if (!r.ok) return { message: r.message };
  revalidatePath("/my");
  return { ok: true, message };
};

/** 칸: inquiryId, itemId, revision, intent(approve·revise), note */
export async function myReviewAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const intent = fd.get("intent");
  return done(await myReview(fd.get("inquiryId"), fd.get("itemId"), Number(fd.get("revision")), intent, fd.get("note")), intent === "revise" ? "수정 요청을 보냈습니다." : "확인했다고 전했습니다.");
}
/** 칸: inquiryId, reviewId */
export async function myCancelReviewAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return done(await myCancelReview(fd.get("inquiryId"), fd.get("reviewId")), "취소했습니다.");
}
/** 칸: inquiryId, projectId, body */
export async function myCommentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return done(await myComment(fd.get("inquiryId"), fd.get("projectId"), null, fd.get("body")), "의견을 보냈습니다.");
}
/** 칸: inquiryId, commentId */
export async function myDeleteCommentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return done(await myDeleteComment(fd.get("inquiryId"), fd.get("commentId")), "지웠습니다.");
}

/** 파일 받기: 누를 때마다 5분짜리 링크. 소속·공개 여부는 DB 가 확인한다 */
export async function myFileAction(inquiryId: string, itemId: string): Promise<ProgressFileLinkResult> {
  const r = await myProgressFileLink(inquiryId, itemId);
  return r.ok ? r : { ok: false, reason: "error", message: r.message };
}

// 공개 동의: /progress 의 동의 카드(CaseConsentSection)를 그대로 쓴다. 첫 값 자리에 접수번호 대신 inquiryId 가 온다
const caseFail = (f: ClientFail): ClientCaseFail => ({ ok: false, reason: f.reason === "rate_limited" ? "rate_limited" : "error", message: f.message });

export async function myCaseLoadAction(inquiryId: string) {
  const r = await myCaseRequests();
  if (!r.ok) return caseFail(r);
  const q = r.inquiries.find((x) => x.inquiryId === inquiryId);
  return { ok: true as const, textVersion: r.textVersion, requests: q?.requests ?? [], consents: q?.consents ?? [] };
}
export async function myCaseGiveAction(inquiryId: string, _last4: string, requestId: string, scope: CaseScope, textVersion: string) {
  const r = await myCaseConsent(inquiryId, requestId, scope, textVersion);
  if (!r.ok) return caseFail(r);
  updateTag(PUBLIC_CASES_TAG);
  return r;
}
/** 철회는 즉시 비공개: 공개 캐시를 바로 지운다 */
export async function myCaseWithdrawAction(inquiryId: string, _last4: string, consentId: string) {
  const r = await myCaseWithdraw(inquiryId, consentId);
  if (!r.ok) return caseFail(r);
  updateTag(PUBLIC_CASES_TAG);
  return r;
}
