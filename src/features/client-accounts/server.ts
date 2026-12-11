import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { connection } from "next/server";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { serviceSignedUrlMaker } from "@/server/supabase/service-storage";
import { fileFailed, fileLinkOf, toProgressProjects, type ProgressFileLinkResult, type ProgressProject } from "@/features/client-progress/server";
import { FEEDBACK_MSG, FEEDBACK_TEXT_MAX, toClientFeedback, type ClientFeedbackProject, type FeedbackFailReason, type ReviewState } from "@/features/client-progress/feedback";
import { CLIENT_CASE_MSG, toCaseLists, type CaseConsentRequest, type MyCaseConsent } from "@/features/showcase/server";
import { isCaseScope } from "@/features/showcase/contract";

/**
 * FLOW-D-IMPL-01 고객 초대 가입·고객 계정 서버 함수(migration 20261211002000).
 * - 초대 토큰: 이 서버가 32바이트 무작위(base64url)를 만들고 DB 에는 sha256 만 보낸다. 링크(/join/<토큰>)는 관리자 화면에 한 번만 보인다. 기록에 남기지 않는다.
 * - 고객 계정 경로는 로그인 세션(auth.uid)으로 상담 소속을 DB 가 확인한다. 볼 수 있는 것·할 수 있는 일은 접수번호 경로와 같다(같은 DB 본문).
 * - service role 을 쓰지 않는다. 고객 정지는 기존 관리자 정지(admin_suspend_account)를 그대로 쓴다.
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const str = (v: unknown) => (typeof v === "string" ? v : null);
const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** 초대 화면이 DB 를 기다리는 한도 */
const JOIN_WAIT_MS = 4000;
async function call(fn: string, args: Record<string, unknown> = {}, timeoutMs?: number) {
  const sb = (await createSupabaseServerClient({ timeoutMs })) as unknown as Rpc;
  return sb.rpc(fn, args);
}

export const newInviteToken = () => randomBytes(32).toString("base64url");
export const inviteTokenHash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
export const CLIENT_JOIN_PATH = "/join/";

// ─────────────── 초대 확인·수락 ───────────────

/** /join/<토큰> 화면: 쓸 수 있는 링크인지(이유는 나누지 않는다) */
export async function checkClientInvite(token: unknown): Promise<{ ok: true; emailMasked: string; companyName: string } | { ok: false }> {
  if (typeof token !== "string" || !TOKEN.test(token)) return { ok: false };
  const { data, error } = await call("public_check_client_invite", { p_token_hash: inviteTokenHash(token) }, JOIN_WAIT_MS);
  if (error) {
    console.error("[checkClientInvite]", error.code ?? "UNKNOWN");
    throw new Error("INVITE_CHECK_FAILED"); // 장애를 「쓸 수 없는 링크」로 알리지 않고 다시 시도하는 오류 화면을 보인다
  }
  const d = (data ?? {}) as Record<string, unknown>;
  return d.ok === true ? { ok: true, emailMasked: String(d.email_masked ?? ""), companyName: String(d.company_name ?? "") } : { ok: false };
}

export type AcceptFail = { ok: false; reason: "invalid" | "staff" | "limit" | "consent" | "error"; message: string };
export const ACCEPT_MSG: Record<AcceptFail["reason"], string> = {
  invalid: "쓸 수 없는 초대 링크입니다. 초대받은 이메일로 가입·로그인했는지, 이메일 확인을 마쳤는지 확인해 주세요.",
  staff: "업무용 계정으로는 고객 초대를 받을 수 없습니다. 다른 이메일로 가입해 주세요.",
  consent: "이용약관과 개인정보 수집·이용에 먼저 동의해 주세요.",
  limit: "이 의뢰에 연결할 수 있는 계정 수(5개)를 넘었습니다. 나다움에 문의해 주세요.",
  error: "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
};
/** 로그인(이메일 확인 마침) 뒤 초대 받기 → 고객 계정·상담 연결 */
export async function acceptClientInvite(token: unknown): Promise<{ ok: true; inquiryId: string; refCode: string } | AcceptFail> {
  const no = (reason: AcceptFail["reason"]): AcceptFail => ({ ok: false, reason, message: ACCEPT_MSG[reason] });
  if (typeof token !== "string" || !TOKEN.test(token)) return no("invalid");
  const { data, error } = await call("accept_client_invite", { p_token_hash: inviteTokenHash(token) });
  if (error) {
    console.error("[acceptClientInvite]", error.code ?? "UNKNOWN");
    return no("error");
  }
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.ok === true) return { ok: true, inquiryId: String(d.inquiry_id), refCode: String(d.ref_code ?? "") };
  return no(d.error === "STAFF_ACCOUNT" ? "staff" : d.error === "LIMIT" ? "limit" : d.error === "CONSENT" ? "consent" : "invalid");
}

export interface ClientConsentText {
  version: string;
  title: string;
  body: string;
}
/** 가입 화면에 보일 필수 동의 2종. 문구가 아직 없거나 오류면 null → 화면은 가입 칸을 닫는다 */
export async function clientConsentTexts(): Promise<{ terms: ClientConsentText; privacy: ClientConsentText } | null> {
  const { data, error } = await call("public_client_consent_texts", {}, JOIN_WAIT_MS);
  if (error) {
    console.error("[clientConsentTexts]", error.code ?? "UNKNOWN");
    return null;
  }
  const d = (data ?? {}) as Record<string, unknown>;
  return d.ok === true ? { terms: d.terms as ClientConsentText, privacy: d.privacy as ClientConsentText } : null;
}

/** 계정을 만들기 전에 초대 링크로 동의를 남긴다. version: 화면에 보여 준 판이 바뀌었으니 문구를 다시 보여 준다 */
export async function recordClientConsent(token: unknown, termsVersion: string, privacyVersion: string): Promise<{ ok: true } | { ok: false; reason: "invalid" | "version" | "error" }> {
  if (typeof token !== "string" || !TOKEN.test(token)) return { ok: false, reason: "invalid" };
  const { data, error } = await call("public_record_client_consent", { p_token_hash: inviteTokenHash(token), p_terms_version: termsVersion, p_privacy_version: privacyVersion }, JOIN_WAIT_MS);
  if (error) {
    console.error("[recordClientConsent]", error.code ?? "UNKNOWN");
    return { ok: false, reason: "error" };
  }
  const d = (data ?? {}) as Record<string, unknown>;
  return d.ok === true ? { ok: true } : { ok: false, reason: d.error === "VERSION" ? "version" : "invalid" };
}

export const INVITE_EMAIL_MSG = {
  email: "초대받은 이메일과 다릅니다. 초대 화면에 보이는 주소를 확인해 주세요.",
  closed: "다른 이메일 입력이 여러 번 있어 이 초대를 닫았습니다. 나다움에 새 초대를 요청해 주세요.",
} as const;
/** 가입 요청 전에 이 초대의 이메일과 같은지(JOIN-J1-PRECHECK-01). 안내용이고 권한은 주지 않는다. 토큰·이메일 원문은 기록하지 않는다 */
export async function checkInviteEmail(token: unknown, email: string): Promise<{ ok: true } | { ok: false; reason: "invalid" | "email" | "closed" | "error" }> {
  if (typeof token !== "string" || !TOKEN.test(token)) return { ok: false, reason: "invalid" };
  const r = await call("public_check_invite_email", { p_token_hash: inviteTokenHash(token), p_email: email }, JOIN_WAIT_MS).then(
    (x) => x,
    (): { data: unknown; error: DbError } => ({ data: null, error: { code: "TIMEOUT", message: "" } }), // 시간 제한·연결 끊김은 던져질 수 있다
  );
  if (r.error) {
    console.error("[checkInviteEmail]", r.error.code ?? "UNKNOWN");
    return { ok: false, reason: "error" };
  }
  const d = (r.data ?? {}) as Record<string, unknown>;
  if (d.ok === true) return { ok: true };
  return { ok: false, reason: d.error === "EMAIL" ? "email" : d.error === "CLOSED" ? "closed" : "invalid" };
}

/** 로그인한 본인 계정으로 동의를 남긴다. 초대 수락은 이 기록이 있어야 된다(링크로만 남긴 동의로는 안 된다) */
export async function recordMyClientConsent(token: unknown, termsVersion: string, privacyVersion: string): Promise<{ ok: true } | { ok: false; reason: "invalid" | "staff" | "version" | "error" }> {
  if (typeof token !== "string" || !TOKEN.test(token)) return { ok: false, reason: "invalid" };
  const { data, error } = await call("record_my_client_consent", { p_token_hash: inviteTokenHash(token), p_terms_version: termsVersion, p_privacy_version: privacyVersion });
  if (error) {
    console.error("[recordMyClientConsent]", error.code ?? "UNKNOWN");
    return { ok: false, reason: "error" };
  }
  const d = (data ?? {}) as Record<string, unknown>;
  return d.ok === true ? { ok: true } : { ok: false, reason: d.error === "VERSION" ? "version" : d.error === "STAFF_ACCOUNT" ? "staff" : "invalid" };
}

/** 로그인한 이메일(고객·업무 구분 없음). 업무용 getSessionUser 는 고객을 비로그인으로 보므로 /join·/my 는 이것을 쓴다 */
export async function clientSessionEmail(): Promise<string | null> {
  await connection(); // 미리 그리기 중 세션 읽기의 Date.now() 거짓 경보를 막는다(POST85-ERROR-SUPPRESS-01 과 같음)
  const { data } = await (await createSupabaseServerClient()).auth.getClaims();
  return str(data?.claims?.email);
}

/** 지금 로그인한 사람이 고객 계정인가(업무 계정이면 client=false). 정지면 suspended=true(고객인지는 알 수 없어 client=false, 정지를 먼저 볼 것). 오류면 null */
export async function myClientAccount(): Promise<{ client: boolean; displayName: string | null; suspended: boolean } | null> {
  const { data, error } = await call("my_client_account");
  if (error) {
    // 정지 계정은 API 사전 요청 함수가 모든 요청을 거절한다
    if (/^\s*ACCOUNT_SUSPENDED:/.test(error.message ?? "")) return { client: false, displayName: null, suspended: true };
    console.error("[myClientAccount]", error.code ?? "UNKNOWN");
    return null;
  }
  const d = (data ?? {}) as Record<string, unknown>;
  return { client: d.client === true, displayName: str(d.display_name), suspended: d.suspended === true };
}

// ─────────────── 고객(/my) ───────────────

export const CLIENT_SUSPENDED_MSG = "이용이 멈춘 계정입니다. 나다움에 문의해 주세요.";
/** 탈퇴한 계정이 로그인하면 로그인 서버가 user_banned 로 거절한다(관리자 정지는 로그인 서버에서 막지 않는다, FLOW-D-WITHDRAW-01) */
export const CLIENT_WITHDRAWN_MSG = "탈퇴한 계정입니다. 다시 이용하려면 나다움에 문의해 주세요.";
export type ClientFailReason = FeedbackFailReason | "not_client" | "suspended" | "stale_text";
export type ClientFail = { ok: false; reason: ClientFailReason; message: string };
const MSG: Record<ClientFailReason, string> = {
  ...FEEDBACK_MSG,
  not_client: "고객 계정으로 로그인해 주세요.",
  suspended: CLIENT_SUSPENDED_MSG,
  stale_text: CLIENT_CASE_MSG.stale_text,
};
const no = (reason: ClientFailReason): ClientFail => ({ ok: false, reason, message: MSG[reason] });
const DB_REASON: Record<string, ClientFailReason> = {
  NOT_CLIENT: "not_client", SUSPENDED: "suspended", INVALID: "invalid", RATE_LIMITED: "rate_limited", STALE: "stale", LOCKED: "locked",
  ACKED: "acked", EXPIRED: "expired", STALE_TEXT: "stale_text",
};

async function clientRpc(fn: string, args: Record<string, unknown> = {}): Promise<{ data: Record<string, unknown> } | { fail: ClientFail }> {
  const { data, error } = await call(fn, args);
  if (error) {
    const head = /^\s*([A-Z_]+):/.exec(error.message ?? "")?.[1] ?? "UNKNOWN";
    console.error(`[client-accounts.${fn}]`, error.code, head);
    return { fail: no(head === "ACCOUNT_SUSPENDED" ? "suspended" : "error") };
  }
  const d = (data ?? {}) as Record<string, unknown>;
  return d.ok === true ? { data: d } : { fail: no(DB_REASON[String(d.error ?? "")] ?? "not_found") };
}
const badId = (...ids: unknown[]) => ids.some((x) => typeof x !== "string" || !UUID.test(x));
const cleanText = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export interface MyInquiry {
  inquiryId: string;
  refCode: string;
  companyName: string;
  receivedAt: string;
  projects: ProgressProject[];
}
/** 연결된 의뢰들의 진행 정보(최근 접수 먼저) */
export async function myProgress(): Promise<{ ok: true; inquiries: MyInquiry[] } | ClientFail> {
  const r = await clientRpc("client_my_progress");
  if ("fail" in r) return r.fail;
  return {
    ok: true,
    inquiries: arr(r.data.inquiries).map((q) => ({
      inquiryId: String(q.inquiry_id), refCode: String(q.ref_code ?? ""), companyName: String(q.company_name ?? ""), receivedAt: String(q.received_at ?? ""),
      projects: toProgressProjects(q.projects),
    })),
  };
}

/** 파일 받기 5분 링크. 로그인·정지·의뢰 연결·고객 공개는 DB 가 확인한다. 스위치(CLIENT_PROGRESS_FILE_LINKS)가 꺼져 있으면 DB 를 부르지 않는다 */
export async function myProgressFileLink(inquiryId: unknown, itemId: unknown): Promise<ProgressFileLinkResult | ClientFail> {
  const sign = await serviceSignedUrlMaker();
  if (!sign) return fileFailed("unavailable");
  if (badId(inquiryId, itemId)) return fileFailed("not_found");
  const r = await clientRpc("client_progress_file", { p_inquiry_id: inquiryId, p_item_id: itemId });
  if ("fail" in r) return r.fail.reason === "not_found" ? fileFailed("not_found") : r.fail;
  return fileLinkOf(sign, r.data);
}

export async function myFeedback(): Promise<{ ok: true; inquiries: { inquiryId: string; projects: ClientFeedbackProject[] }[] } | ClientFail> {
  const r = await clientRpc("client_my_feedback");
  if ("fail" in r) return r.fail;
  return { ok: true, inquiries: arr(r.data.inquiries).map((q) => ({ inquiryId: String(q.inquiry_id), projects: toClientFeedback(q) })) };
}

export async function myCaseRequests(): Promise<{ ok: true; textVersion: string; inquiries: { inquiryId: string; requests: CaseConsentRequest[]; consents: MyCaseConsent[] }[] } | ClientFail> {
  const r = await clientRpc("client_case_requests");
  if ("fail" in r) return r.fail;
  return {
    ok: true,
    textVersion: String(r.data.consent_text_version ?? ""),
    inquiries: arr(r.data.inquiries).map((q) => ({ inquiryId: String(q.inquiry_id), ...toCaseLists(q) })),
  };
}

/** 확인했어요(approve)·수정 요청(revise). 승인은 계약 효력 없는 확인 표시(주인님 결정 12-10) */
export async function myReview(inquiryId: unknown, itemId: unknown, itemRevision: unknown, action: unknown, note: unknown): Promise<{ ok: true; id: string; state: ReviewState } | ClientFail> {
  const n = cleanText(note);
  if (badId(inquiryId, itemId) || !Number.isInteger(itemRevision) || (itemRevision as number) < 1 || (action !== "approve" && action !== "revise")
      || (action === "revise" && !n) || (n?.length ?? 0) > FEEDBACK_TEXT_MAX) return no("invalid");
  const r = await clientRpc("client_review", { p_inquiry_id: inquiryId, p_item_id: itemId, p_item_revision: itemRevision, p_action: action, p_note: n });
  if ("fail" in r) return r.fail;
  const s = r.data.state;
  return { ok: true, id: String(r.data.id), state: s === "approved" || s === "stale" || s === "revise" ? s : "none" };
}

export async function myCancelReview(inquiryId: unknown, reviewId: unknown): Promise<{ ok: true } | ClientFail> {
  if (badId(inquiryId, reviewId)) return no("invalid");
  const r = await clientRpc("client_review_cancel", { p_inquiry_id: inquiryId, p_review_id: reviewId });
  return "fail" in r ? r.fail : { ok: true };
}

export async function myComment(inquiryId: unknown, projectId: unknown, itemId: unknown, body: unknown): Promise<{ ok: true; id: string } | ClientFail> {
  const b = cleanText(body);
  const item = itemId === null || itemId === undefined || itemId === "" ? null : itemId;
  if (badId(inquiryId, projectId) || (item !== null && badId(item)) || !b || b.length > FEEDBACK_TEXT_MAX) return no("invalid");
  const r = await clientRpc("client_comment", { p_inquiry_id: inquiryId, p_project_id: projectId, p_item_id: item, p_body: b });
  return "fail" in r ? r.fail : { ok: true, id: String(r.data.id) };
}

export async function myDeleteComment(inquiryId: unknown, commentId: unknown): Promise<{ ok: true } | ClientFail> {
  if (badId(inquiryId, commentId)) return no("invalid");
  const r = await clientRpc("client_comment_delete", { p_inquiry_id: inquiryId, p_comment_id: commentId });
  return "fail" in r ? r.fail : { ok: true };
}

/** 공개 동의의 EXPIRED 는 「요청이 끝남」이다(의견의 「10분 지남」과 다르다) */
const caseFail = (f: ClientFail): ClientFail => (f.reason === "expired" ? { ...f, message: CLIENT_CASE_MSG.expired } : f);

export async function myCaseConsent(inquiryId: unknown, requestId: unknown, scope: unknown, textVersion: unknown): Promise<{ ok: true } | ClientFail> {
  if (badId(inquiryId, requestId) || !isCaseScope(scope) || typeof textVersion !== "string" || textVersion.length > 60) return no("invalid");
  const r = await clientRpc("client_case_consent", { p_inquiry_id: inquiryId, p_request_id: requestId, p_scope: scope, p_text_version: textVersion });
  return "fail" in r ? caseFail(r.fail) : { ok: true };
}

/** 철회. 내려간 사진은 관리자 목록이 열릴 때 정리된다(고객은 저장소 지우기 권한이 없다) */
export async function myCaseWithdraw(inquiryId: unknown, consentId: unknown): Promise<{ ok: true } | ClientFail> {
  if (badId(inquiryId, consentId)) return no("invalid");
  const r = await clientRpc("client_case_withdraw", { p_inquiry_id: inquiryId, p_consent_id: consentId });
  return "fail" in r ? caseFail(r.fail) : { ok: true };
}

// ─────────────── 관리자 ───────────────

function adminFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  const h = /^\s*VALIDATION:\s*(.+)$/s.exec(m);
  if (h && /[가-힣]/.test(h[1]!)) return fail("VALIDATION", h[1]!.trim().replace(/([^.])$/, "$1."));
  if (/^\s*NOT_FOUND:/.test(m)) return fail("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}
const NOT_FOUND = () => fail<never>("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");

/** 초대 만들기. joinPath 는 이 응답에서만 받는다(다시 볼 수 없음 → 잃어버리면 새로 만든다. 앞 초대는 닫힌다) */
export async function adminCreateClientInvite(inquiryId: string, email: string): Promise<Result<{ id: string; expiresAt: string; joinPath: string }>> {
  if (!UUID.test(inquiryId)) return NOT_FOUND();
  const token = newInviteToken();
  const { data, error } = await call("admin_create_client_invite", { p_inquiry_id: inquiryId, p_email: email, p_token_hash: inviteTokenHash(token) });
  if (error) return adminFail("adminCreateClientInvite", error);
  const d = (data ?? {}) as Record<string, unknown>;
  return ok({ id: String(d.id), expiresAt: String(d.expires_at ?? ""), joinPath: CLIENT_JOIN_PATH + token });
}

export async function adminRevokeClientInvite(id: string): Promise<Result<null>> {
  if (!UUID.test(id)) return NOT_FOUND();
  const { error } = await call("admin_revoke_client_invite", { p_id: id });
  return error ? adminFail("adminRevokeClientInvite", error) : ok(null);
}

export interface ClientAccountRow {
  userId: string;
  emailMasked: string;
  displayName: string;
  linkedAt: string;
  unlinkedAt: string | null;
  /** 정지 기록이 있음(관리자 정지·이용 종료 모두) */
  suspended: boolean;
  /** 고객이 직접 이용 종료(탈퇴). 화면은 이 값이 true 면 「정지」 대신 이용 종료로 보여 준다 */
  withdrawn: boolean;
}
export interface ClientInviteRow {
  id: string;
  emailMasked: string;
  status: "open" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  createdAt: string;
  acceptedAt: string | null;
}
export async function adminListClientAccounts(inquiryId: string): Promise<Result<{ accounts: ClientAccountRow[]; invites: ClientInviteRow[] }>> {
  if (!UUID.test(inquiryId)) return NOT_FOUND();
  const { data, error } = await call("admin_list_client_accounts", { p_inquiry_id: inquiryId });
  if (error) return adminFail("adminListClientAccounts", error);
  const d = (data ?? {}) as Record<string, unknown>;
  const st = (v: unknown): ClientInviteRow["status"] => (v === "accepted" || v === "revoked" || v === "expired" ? v : "open");
  return ok({
    accounts: arr(d.accounts).map((a) => ({
      userId: String(a.user_id), emailMasked: String(a.email_masked ?? ""), displayName: String(a.display_name ?? ""),
      linkedAt: String(a.linked_at ?? ""), unlinkedAt: str(a.unlinked_at), suspended: a.suspended === true, withdrawn: a.withdrawn === true,
    })),
    invites: arr(d.invites).map((v) => ({
      id: String(v.id), emailMasked: String(v.email_masked ?? ""), status: st(v.status), expiresAt: String(v.expires_at ?? ""),
      createdAt: String(v.created_at ?? ""), acceptedAt: str(v.accepted_at),
    })),
  });
}

export async function adminUnlinkClientAccount(userId: string, inquiryId: string): Promise<Result<null>> {
  if (!UUID.test(userId) || !UUID.test(inquiryId)) return NOT_FOUND();
  const { error } = await call("admin_unlink_client_account", { p_user_id: userId, p_inquiry_id: inquiryId });
  return error ? adminFail("adminUnlinkClientAccount", error) : ok(null);
}

/** 고객 탈퇴 = 이용 종료(FLOW-D-WITHDRAW-01). 지우지 않고 막는다. 10분 안에 비밀번호로 로그인한 세션이어야 한다(auth-actions 의 clientWithdrawAction) */
export async function withdrawMyClientAccount(email: string): Promise<boolean> {
  const { error } = await call("withdraw_my_client_account", { p_email: email });
  if (error) console.error("[withdrawMyClientAccount]", error.code ?? "UNKNOWN");
  return !error;
}
