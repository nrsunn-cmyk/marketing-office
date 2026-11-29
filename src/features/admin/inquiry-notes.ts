import "server-only";
import type { AdminPublicInquiry } from "@/features/public-inquiries/contract";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { toAdminPublicInquiry } from "./server";

/**
 * ADM-A1(migration 20261130001000): 공개 상담 메모·다음 연락일 서버 함수.
 * - 기존 관례 그대로: 관리자가 아니면 NOT_FOUND(화면은 notFound()). 관리자 판별·열람 기록은 DB 가 한다.
 * - 메모는 고칠 수 없다. 지우기는 deleteInquiryNote 로만(되돌릴 수 없음, 기록 남김 — 주인님 결정 2026-11-30).
 *   상담을 지우면 메모도 함께 지워진다(DB cascade).
 * - 서버 기록(console)에는 오류 코드만. 메모 본문은 남기지 않는다.
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const rpcClient = async () => (await createSupabaseServerClient()) as unknown as Rpc;

export const INQUIRY_NOTE_MAX = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const MSG = {
  notFound: "페이지를 찾을 수 없습니다.",
  inquiryNotFound: "상담 접수를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.",
  error: "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  nextConflict: "다른 관리자가 먼저 다음 연락일을 바꿨습니다. 새로 고친 뒤 다시 시도해 주세요.",
  noteEmpty: "메모 내용을 입력해 주세요.",
  noteTooLong: `메모는 ${INQUIRY_NOTE_MAX}자 이하로 입력해 주세요.`,
  badDate: "날짜 형식이 올바르지 않습니다.",
  noteNotFound: "메모를 찾을 수 없습니다. 이미 지워졌을 수 있습니다.",
} as const;

function dbFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", MSG.notFound);
  const v = /^\s*VALIDATION:\s*(.+)$/s.exec(m);
  if (v && /[가-힣]/.test(v[1]!)) {
    const t = v[1]!.trim();
    return fail("VALIDATION", t.endsWith(".") ? t : `${t}.`);
  }
  if (/^\s*CONFLICT:/.test(m)) return fail("CONFLICT", MSG.nextConflict);
  if (/^\s*NOT_FOUND:/.test(m)) return fail("NOT_FOUND", MSG.inquiryNotFound);
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", MSG.error);
}

/** 날짜 글자(YYYY-MM-DD)가 실제 있는 날인지 */
export function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export interface InquiryNote {
  id: string;
  body: string;
  createdAt: string;
  authorEmail: string | null;
}
export interface InquiryFollowup {
  nextContactOn: string | null;
  notes: InquiryNote[];
}

/** 상담 1건의 메모(최신 순, 최대 200개)와 다음 연락일 */
export async function getInquiryFollowup(inquiryId: string): Promise<Result<InquiryFollowup>> {
  if (!UUID.test(inquiryId)) return fail("NOT_FOUND", MSG.inquiryNotFound);
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_public_inquiry_followup", { p_inquiry_id: inquiryId });
  if (error) return dbFail("getInquiryFollowup", error);
  const j = (data ?? {}) as { nextContactOn?: unknown; notes?: unknown };
  const notes = (Array.isArray(j.notes) ? j.notes : []).map((n: Record<string, unknown>) => ({
    id: String(n.id),
    body: String(n.body ?? ""),
    createdAt: String(n.createdAt),
    authorEmail: typeof n.authorEmail === "string" ? n.authorEmail : null,
  }));
  return ok({ nextContactOn: isIsoDate(j.nextContactOn) ? j.nextContactOn : null, notes });
}

/** 줄바꿈을 LF 하나로(브라우저 폼은 CRLF 로 보낸다 — 한 줄바꿈이 두 글자로 세지지 않게, QA-ADM-A1-NOTES-01 D1) + 앞뒤 공백 제거 */
export const normalizeNoteBody = (v: string) => v.replace(/\r\n?/g, "\n").trim();

/** 메모 더하기(줄바꿈 맞춤, 앞뒤 공백 뗌, 1~1000자) */
export async function addInquiryNote(input: { inquiryId: string; body: string }): Promise<Result<{ id: string; createdAt: string }>> {
  const body = normalizeNoteBody(input.body);
  if (!body) return fail("VALIDATION", MSG.noteEmpty);
  if ([...body].length > INQUIRY_NOTE_MAX) return fail("VALIDATION", MSG.noteTooLong);
  if (!UUID.test(input.inquiryId)) return fail("NOT_FOUND", MSG.inquiryNotFound);
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_add_public_inquiry_note", { p_inquiry_id: input.inquiryId, p_body: body });
  if (error) return dbFail("addInquiryNote", error);
  const row = (Array.isArray(data) ? data[0] : data) as { id?: unknown; created_at?: unknown } | undefined;
  if (!row?.id) return fail("ERROR", MSG.error);
  return ok({ id: String(row.id), createdAt: String(row.created_at) });
}

/**
 * 다음 연락일 정하기(date)·지우기(null). expected = 화면이 보던 값(없었으면 null).
 * 그사이 다른 관리자가 바꿨으면 CONFLICT. 오늘(한국)부터 2년 안만 DB 가 받는다.
 */
export async function setInquiryNextContact(input: {
  inquiryId: string;
  date: string | null;
  expected: string | null;
}): Promise<Result<{ nextContactOn: string | null }>> {
  if ((input.date !== null && !isIsoDate(input.date)) || (input.expected !== null && !isIsoDate(input.expected))) return fail("VALIDATION", MSG.badDate);
  if (!UUID.test(input.inquiryId)) return fail("NOT_FOUND", MSG.inquiryNotFound);
  const sb = await rpcClient();
  const { error } = await sb.rpc("admin_set_public_inquiry_next_contact", { p_inquiry_id: input.inquiryId, p_date: input.date, p_expected: input.expected });
  if (error) return dbFail("setInquiryNextContact", error);
  return ok({ nextContactOn: input.date });
}

/** 메모 1개 지우기(되돌릴 수 없음). 이미 지워졌으면 NOT_FOUND */
export async function deleteInquiryNote(noteId: string): Promise<Result<{ id: string; inquiryId: string }>> {
  if (!UUID.test(noteId)) return fail("NOT_FOUND", MSG.noteNotFound);
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_delete_public_inquiry_note", { p_note_id: noteId });
  if (error) {
    if (/^\s*NOT_FOUND:/.test(error.message ?? "")) return fail("NOT_FOUND", MSG.noteNotFound);
    return dbFail("deleteInquiryNote", error);
  }
  const row = (Array.isArray(data) ? data[0] : data) as { id?: unknown; inquiry_id?: unknown } | undefined;
  if (!row?.id) return fail("ERROR", MSG.error);
  return ok({ id: String(row.id), inquiryId: String(row.inquiry_id) });
}

export type DueInquiry = AdminPublicInquiry & { nextContactOn: string; noteCount: number };

/** 오늘(한국)까지 연락할 상담(연락일 지난 건 포함, 종료 제외). 연락일 이른 순, 최대 limit(1~200)건 */
export async function listDueInquiries(limit = 100): Promise<Result<DueInquiry[]>> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_list_public_inquiries_due", { p_limit: Math.min(200, Math.max(1, Math.trunc(limit))) });
  if (error) return dbFail("listDueInquiries", error);
  return ok(
    ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      ...toAdminPublicInquiry(r),
      nextContactOn: String(r.next_contact_on),
      noteCount: Number(r.note_count ?? 0),
    })),
  );
}
