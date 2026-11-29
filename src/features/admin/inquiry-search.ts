import "server-only";
import type { AdminPublicInquiry, PublicInquiryStatus } from "@/features/public-inquiries/contract";
import { isPublicInquiryStatus } from "@/features/public-inquiries/contract";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { isIsoDate } from "./inquiry-notes";
import { toAdminPublicInquiry, type AdminPublicInquiryCursor } from "./server";

/**
 * ADM-A5 일부(migration 20261130002000): 공개 상담 검색·접수 기간. CSV 내보내기는 없다(주인님 결정 전).
 * - 검색어: 업체명·담당자·접수 번호(글자 그대로), 숫자 4개 이상이면 전화번호 숫자에서도. 50자 이하.
 * - 기간: 접수 한국 날짜, 끝일 포함, 최대 366일. 검색어나 기간 중 하나는 있어야 한다.
 * - 관리자가 아니면 NOT_FOUND. 서버 기록에는 오류 코드만(검색어는 남기지 않는다).
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const rpcClient = async () => (await createSupabaseServerClient()) as unknown as Rpc;

export const INQUIRY_SEARCH_MAX = 50;
export const INQUIRY_SEARCH_MAX_DAYS = 366;

export interface InquirySearch {
  q?: string | null;
  from?: string | null;
  to?: string | null;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** 화면 입력 검사(DB 와 같은 규칙). 맞으면 null, 아니면 안내 문구 */
export function inquirySearchError(s: InquirySearch): string | null {
  const q = (s.q ?? "").trim();
  const from = s.from || null;
  const to = s.to || null;
  if ([...q].length > INQUIRY_SEARCH_MAX) return `검색어는 ${INQUIRY_SEARCH_MAX}자 이하로 입력해 주세요.`;
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to))) return "날짜 형식이 올바르지 않습니다.";
  if (from && to && from > to) return "기간은 시작일이 끝일보다 앞서야 합니다.";
  if (from && to && dayDiff(from, to) + 1 > INQUIRY_SEARCH_MAX_DAYS) return `기간은 최대 ${INQUIRY_SEARCH_MAX_DAYS}일입니다.`;
  if (!q && !from && !to) return "검색어나 기간을 하나 이상 입력해 주세요.";
  return null;
}

/** 검색 조건이 하나라도 있는지(없으면 화면은 평소 목록) */
export const hasInquirySearch = (s: InquirySearch) => Boolean((s.q ?? "").trim() || s.from || s.to);

export async function searchAdminPublicInquiries(
  s: InquirySearch & { status?: PublicInquiryStatus; limit?: number; before?: AdminPublicInquiryCursor },
): Promise<Result<{ rows: AdminPublicInquiry[]; next: AdminPublicInquiryCursor | null }>> {
  const err = inquirySearchError(s);
  if (err) return fail("VALIDATION", err);
  if (s.status !== undefined && !isPublicInquiryStatus(s.status)) return fail("VALIDATION", "알 수 없는 상담 상태입니다.");
  const limit = Math.min(200, Math.max(1, Math.trunc(s.limit ?? 50)));
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_search_public_inquiries", {
    p_q: (s.q ?? "").trim() || null,
    p_from: s.from || null,
    p_to: s.to || null,
    p_status: s.status ?? null,
    p_limit: limit,
    p_before_created: s.before?.beforeCreated ?? null,
    p_before_id: s.before?.beforeId ?? null,
  });
  if (error) {
    const m = error.message ?? "";
    if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
    const v = /^\s*VALIDATION:\s*(.+)$/s.exec(m);
    if (v && /[가-힣]/.test(v[1]!)) return fail("VALIDATION", v[1]!.trim().replace(/([^.])$/, "$1."));
    console.error("[searchAdminPublicInquiries]", error.code ?? "UNKNOWN");
    return fail("ERROR", "공개 상담을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  const rows = ((data ?? []) as Array<Record<string, unknown>>).map(toAdminPublicInquiry);
  const last = rows.at(-1);
  return ok({ rows, next: rows.length === limit && last ? { beforeCreated: last.createdAt, beforeId: last.id } : null });
}
