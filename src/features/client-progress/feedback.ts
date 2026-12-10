import "server-only";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { clientHashOf, clientIpFrom } from "@/features/public-inquiries/server";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { normalizeLookupInput } from "./server";

/**
 * FLOW-C-IMPL-01 결과물별 승인·수정 요청·댓글 서버 함수(migration 20261211001000).
 * - 고객(진행 조회 화면 /progress): 접수번호 + 전화 끝 4자리, 진행 조회·FLOW-B 와 같은 서명 키·접속 구분 값. 입력값·본문은 서버 기록에 남기지 않는다.
 *   승인은 계약 효력 없는 확인 표시다(주인님 결정 12-10) → 화면 문구는 「확인했어요」.
 * - 관리자: 관리자가 아니면 NOT_FOUND. 확인 표시 뒤에는 고객이 취소·삭제할 수 없다. 단계는 바꾸지 않는다(all_approved 는 안내용).
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const str = (v: unknown) => (typeof v === "string" ? v : null);
const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const FEEDBACK_TEXT_MAX = 1000;

export type ReviewState = "none" | "approved" | "stale" | "revise";
export type ReviewAction = "approve" | "revise";
const isState = (v: unknown): v is ReviewState => v === "none" || v === "approved" || v === "stale" || v === "revise";

export interface ClientReview {
  id: string;
  action: ReviewAction;
  note: string | null;
  itemRevision: number;
  createdAt: string;
  cancelled: boolean;
  acked: boolean;
  canCancel: boolean;
}
export interface ClientFeedbackItem {
  id: string;
  revision: number;
  reviewable: boolean;
  state: ReviewState | null;
  reviews: ClientReview[];
}
export interface FeedbackComment {
  id: string;
  itemId: string | null;
  author: "client" | "admin";
  body: string | null;
  deleted: boolean;
  acked: boolean;
  canDelete: boolean;
  createdAt: string;
}
export interface ClientFeedbackProject {
  id: string;
  items: ClientFeedbackItem[];
  comments: FeedbackComment[];
}

// ─────────────── 고객 ───────────────

const signingKey = () => process.env.PUBLIC_INQUIRY_SIGNING_KEY?.trim() || "";
export const signFeedbackCall = (key: string, msg: string) => createHmac("sha256", key).update(msg, "utf8").digest("hex");
/** 본문은 서명에 sha256 으로 넣는다(DB app.feedback_text_hash 와 같음). null 은 빈칸 */
export const feedbackTextHash = (s: string | null) => (s === null ? "" : createHash("sha256").update(s, "utf8").digest("hex"));

export type FeedbackFailReason = "invalid" | "not_found" | "rate_limited" | "stale" | "locked" | "acked" | "expired" | "unavailable" | "error";
export type FeedbackFail = { ok: false; reason: FeedbackFailReason; message: string };
export const FEEDBACK_MSG: Record<FeedbackFailReason, string> = {
  invalid: "입력 내용을 확인해 주세요. 수정 요청과 댓글은 1~1000자입니다.",
  not_found: "자료를 찾지 못했습니다. 화면을 새로 고쳐 주세요.",
  rate_limited: "짧은 시간에 너무 많이 보내셨습니다. 10분 뒤 다시 시도해 주세요.",
  stale: "그사이 자료가 바뀌었습니다. 화면을 새로 고친 뒤 새 자료를 보고 다시 남겨 주세요.",
  locked: "진행이 멈춘 의뢰라 의견을 받을 수 없습니다. 문의해 주세요.",
  acked: "나다움이 이미 확인한 의견이라 취소할 수 없습니다. 새 의견을 남겨 주세요.",
  expired: "남긴 지 10분이 지나 지울 수 없습니다.",
  unavailable: "지금은 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  error: "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
};
const fbFail = (reason: FeedbackFailReason): FeedbackFail => ({ ok: false, reason, message: FEEDBACK_MSG[reason] });
const DB_REASON: Record<string, FeedbackFailReason> = {
  INVALID: "invalid", RATE_LIMITED: "rate_limited", STALE: "stale", LOCKED: "locked", ACKED: "acked", EXPIRED: "expired",
};

type Kind = "read" | "review" | "review_cancel" | "comment" | "comment_delete";
const RPC: Record<Kind, string> = {
  read: "public_progress_feedback", review: "public_progress_review", review_cancel: "public_progress_review_cancel",
  comment: "public_progress_comment", comment_delete: "public_progress_comment_delete",
};

async function clientCall(kind: Kind, refCode: unknown, last4: unknown, ip: string, extra: string, args: Record<string, unknown>) {
  const key = signingKey();
  if (!key) return { fail: fbFail("unavailable") };
  const input = normalizeLookupInput(refCode, last4);
  if (!input) return { fail: fbFail("invalid") };
  const clientHash = clientHashOf(key, ip);
  const signedAt = Date.now();
  const nonce = randomUUID();
  const msg = `public_feedback_${kind}|${signedAt}|${nonce}|${clientHash}|${input.refCode}|${input.last4}${extra}`;
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;
  const { data, error } = await sb.rpc(RPC[kind], {
    p_ref_code: input.refCode, p_phone_last4: input.last4, p_client_hash: clientHash, p_signed_at: signedAt, p_nonce: nonce, p_signature: signFeedbackCall(key, msg), ...args,
  });
  if (error) {
    const head = /^\s*([A-Z_]+):/.exec(error.message ?? "")?.[1] ?? "UNKNOWN";
    console.error(`[feedback.client.${kind}]`, error.code, head);
    return { fail: fbFail(head === "NOT_CONFIGURED" || head === "BAD_SIGNATURE" ? "unavailable" : "error") };
  }
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.ok !== true) return { fail: fbFail(DB_REASON[String(d.error ?? "")] ?? "not_found") };
  return { data: d };
}

/** 화면 입력 → DB 로 보낼 글(앞뒤 공백 정리, 빈 글은 null). 서명과 DB 저장이 같은 글을 보게 한 곳에서 정한다 */
const cleanText = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function toClientFeedback(d: Record<string, unknown>): ClientFeedbackProject[] {
  return arr(d.projects).map((p) => ({
    id: String(p.id),
    items: arr(p.items).map((i) => ({
      id: String(i.id),
      revision: Number(i.revision ?? 1),
      reviewable: i.reviewable === true,
      state: isState(i.state) ? i.state : null,
      reviews: arr(i.reviews).map((r) => ({
        id: String(r.id), action: r.action === "revise" ? "revise" : "approve", note: str(r.note), itemRevision: Number(r.item_revision ?? 1),
        createdAt: String(r.created_at ?? ""), cancelled: r.cancelled === true, acked: r.acked === true, canCancel: r.can_cancel === true,
      })),
    })),
    comments: arr(p.comments).map((c) => ({
      id: String(c.id), itemId: str(c.item_id), author: c.author === "admin" ? "admin" : "client", body: str(c.body),
      deleted: c.deleted === true, acked: c.acked === true, canDelete: c.can_delete === true, createdAt: String(c.created_at ?? ""),
    })),
  }));
}

/** 진행 조회 화면: 자료별 확인 상태·내 기록·댓글 */
export async function feedbackFromRequest(refCode: unknown, last4: unknown): Promise<{ ok: true; projects: ClientFeedbackProject[] } | FeedbackFail> {
  const r = await clientCall("read", refCode, last4, clientIpFrom(await headers()), "", {});
  return r.fail ?? { ok: true, projects: toClientFeedback(r.data) };
}

/** 확인했어요(approve)·수정 요청(revise). itemRevision 은 화면이 보여 준 자료 판 */
export async function reviewItemFromRequest(refCode: unknown, last4: unknown, itemId: unknown, itemRevision: unknown, action: unknown, note: unknown): Promise<{ ok: true; id: string; state: ReviewState } | FeedbackFail> {
  const n = cleanText(note);
  if (typeof itemId !== "string" || !UUID.test(itemId) || !Number.isInteger(itemRevision) || (itemRevision as number) < 1
      || (action !== "approve" && action !== "revise") || (action === "revise" && !n) || (n?.length ?? 0) > FEEDBACK_TEXT_MAX) return fbFail("invalid");
  const r = await clientCall("review", refCode, last4, clientIpFrom(await headers()), `|${itemId}|${itemRevision}|${action}|${feedbackTextHash(n)}`, {
    p_item_id: itemId, p_item_revision: itemRevision, p_action: action, p_note: n,
  });
  if (r.fail) return r.fail;
  return { ok: true, id: String(r.data.id), state: isState(r.data.state) ? r.data.state : "none" };
}

export async function cancelReviewFromRequest(refCode: unknown, last4: unknown, reviewId: unknown): Promise<{ ok: true } | FeedbackFail> {
  if (typeof reviewId !== "string" || !UUID.test(reviewId)) return fbFail("invalid");
  const r = await clientCall("review_cancel", refCode, last4, clientIpFrom(await headers()), `|${reviewId}`, { p_review_id: reviewId });
  return r.fail ?? { ok: true };
}

/** 댓글. itemId 가 없으면 프로젝트 전체 */
export async function commentFromRequest(refCode: unknown, last4: unknown, projectId: unknown, itemId: unknown, body: unknown): Promise<{ ok: true; id: string } | FeedbackFail> {
  const b = cleanText(body);
  const item = itemId === null || itemId === undefined || itemId === "" ? null : itemId;
  if (typeof projectId !== "string" || !UUID.test(projectId) || (item !== null && (typeof item !== "string" || !UUID.test(item))) || !b || b.length > FEEDBACK_TEXT_MAX) return fbFail("invalid");
  const r = await clientCall("comment", refCode, last4, clientIpFrom(await headers()), `|${projectId}|${item ?? "-"}|${feedbackTextHash(b)}`, {
    p_project_id: projectId, p_item_id: item, p_body: b,
  });
  return r.fail ?? { ok: true, id: String(r.data.id) };
}

export async function deleteCommentFromRequest(refCode: unknown, last4: unknown, commentId: unknown): Promise<{ ok: true } | FeedbackFail> {
  if (typeof commentId !== "string" || !UUID.test(commentId)) return fbFail("invalid");
  const r = await clientCall("comment_delete", refCode, last4, clientIpFrom(await headers()), `|${commentId}`, { p_comment_id: commentId });
  return r.fail ?? { ok: true };
}

// ─────────────── 관리자 ───────────────

function adminFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  const h = /^\s*VALIDATION:\s*(?:[a-z_]+:\s*)?(.+)$/s.exec(m);
  if (h && /[가-힣]/.test(h[1]!)) return fail("VALIDATION", h[1]!.trim().replace(/([^.])$/, "$1."));
  if (/^\s*NOT_FOUND:/.test(m)) return fail("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}
async function adminRpc(fn: string, args: Record<string, unknown>) {
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;
  return sb.rpc(fn, args);
}

export interface FeedbackInboxEntry {
  kind: "review" | "comment";
  id: string;
  projectId: string;
  projectTitle: string;
  refCode: string;
  itemId: string | null;
  itemTitle: string | null;
  action: ReviewAction | null;
  body: string | null;
  createdAt: string;
}
export interface AdminReview {
  id: string;
  action: ReviewAction;
  note: string | null;
  itemRevision: number;
  createdAt: string;
  cancelledAt: string | null;
  ackedAt: string | null;
}
export interface AdminFeedbackItem {
  id: string;
  title: string;
  kind: string;
  revision: number;
  clientVisible: boolean;
  state: ReviewState | null;
  reviews: AdminReview[];
}
export interface AdminFeedbackComment {
  id: string;
  itemId: string | null;
  author: "client" | "admin";
  body: string | null;
  createdAt: string;
  deletedAt: string | null;
  deletedBy: "client" | "admin" | null;
  ackedAt: string | null;
}

/** 확인 전 고객 의견(모든 프로젝트) */
export async function adminFeedbackInbox(limit = 50): Promise<Result<{ total: number; items: FeedbackInboxEntry[] }>> {
  const { data, error } = await adminRpc("admin_list_feedback_inbox", { p_limit: limit });
  if (error) return adminFail("adminFeedbackInbox", error);
  const d = (data ?? {}) as Record<string, unknown>;
  return ok({
    total: Number(d.total ?? 0),
    items: arr(d.items).map((x) => ({
      kind: x.kind === "comment" ? "comment" : "review", id: String(x.id), projectId: String(x.project_id), projectTitle: String(x.project_title ?? ""),
      refCode: String(x.ref_code ?? ""), itemId: str(x.item_id), itemTitle: str(x.item_title),
      action: x.action === "approve" || x.action === "revise" ? x.action : null, body: str(x.body), createdAt: String(x.created_at ?? ""),
    })),
  });
}

/** 한 프로젝트의 의견 전체. allApproved 는 「완료로 바꿀 수 있음」 안내용(단계는 바꾸지 않는다) */
export async function adminProjectFeedback(projectId: string): Promise<Result<{ allApproved: boolean; items: AdminFeedbackItem[]; comments: AdminFeedbackComment[] }>> {
  if (!UUID.test(projectId)) return fail("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
  const { data, error } = await adminRpc("admin_get_project_feedback", { p_project_id: projectId });
  if (error) return adminFail("adminProjectFeedback", error);
  const d = (data ?? {}) as Record<string, unknown>;
  return ok({
    allApproved: d.all_approved === true,
    items: arr(d.items).map((i) => ({
      id: String(i.id), title: String(i.title ?? ""), kind: String(i.kind ?? ""), revision: Number(i.revision ?? 1), clientVisible: i.client_visible === true,
      state: isState(i.state) ? i.state : null,
      reviews: arr(i.reviews).map((r) => ({
        id: String(r.id), action: r.action === "revise" ? "revise" : "approve", note: str(r.note), itemRevision: Number(r.item_revision ?? 1),
        createdAt: String(r.created_at ?? ""), cancelledAt: str(r.cancelled_at), ackedAt: str(r.acked_at),
      })),
    })),
    comments: arr(d.comments).map((c) => ({
      id: String(c.id), itemId: str(c.item_id), author: c.author === "admin" ? "admin" : "client", body: str(c.body), createdAt: String(c.created_at ?? ""),
      deletedAt: str(c.deleted_at), deletedBy: c.deleted_by === "client" || c.deleted_by === "admin" ? c.deleted_by : null, ackedAt: str(c.acked_at),
    })),
  });
}

/** 확인 표시(한 번에 200개까지). 돌려줌: 표시한 개수 */
export async function adminAckFeedback(reviewIds: string[], commentIds: string[]): Promise<Result<number>> {
  const ids = (xs: string[]) => xs.filter((x) => UUID.test(x));
  const { data, error } = await adminRpc("admin_ack_feedback", { p_review_ids: ids(reviewIds), p_comment_ids: ids(commentIds) });
  if (error) return adminFail("adminAckFeedback", error);
  return ok(Number(data ?? 0));
}

/** 관리자 답글(고객 화면에 바로 보인다) */
export async function adminReplyFeedback(projectId: string, itemId: string | null, body: string): Promise<Result<{ id: string }>> {
  if (!UUID.test(projectId) || (itemId !== null && !UUID.test(itemId))) return fail("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
  const { data, error } = await adminRpc("admin_reply_feedback", { p_project_id: projectId, p_item_id: itemId, p_body: body });
  if (error) return adminFail("adminReplyFeedback", error);
  return ok({ id: String(data) });
}

export async function adminHideFeedbackComment(commentId: string): Promise<Result<null>> {
  if (!UUID.test(commentId)) return fail("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
  const { error } = await adminRpc("admin_hide_feedback_comment", { p_id: commentId });
  return error ? adminFail("adminHideFeedbackComment", error) : ok(null);
}
