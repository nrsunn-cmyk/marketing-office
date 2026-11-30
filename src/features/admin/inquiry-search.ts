import "server-only";
import type { AdminPublicInquiry, PublicInquiryStatus } from "@/features/public-inquiries/contract";
import { isPublicInquiryStatus, PUBLIC_INQUIRY_STATUS_LABELS, serviceLabel } from "@/features/public-inquiries/contract";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { isIsoDate } from "./inquiry-notes";
import { toAdminPublicInquiry, type AdminPublicInquiryCursor } from "./server";

/**
 * ADM-A5(migration 20261130002000): 공개 상담 검색·접수 기간·CSV 내보내기(주인님 결정 2026-11-30).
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

// ─────────────────────────────────────────────
// CSV 내보내기(주인님 결정 2026-11-30). 개인정보가 담긴 파일이라
//   · 기간 필수·최대 5000건(DB 가 막는다), 내보낸 사실은 DB 가 별도 동작 이름으로 기록한다.
//   · 엑셀이 수식으로 읽지 않게 = + - @ 탭·CR 로 시작하는 칸 앞에 ' 를 붙인다(CSV 수식 주입 방지).
//   · 엑셀에서 한글이 깨지지 않게 UTF-8 BOM, 줄끝은 CRLF.
// ─────────────────────────────────────────────
export const INQUIRY_EXPORT_MAX = 5000;

const CSV_HEAD = ["접수 번호", "접수 시각(한국)", "처리 상태", "업체명", "담당자", "연락처", "서비스", "기타 서비스", "요청 내용", "참고 URL", "희망 일정", "예산", "개인정보 동의 시각(한국)", "동의 판", "상태 바꾼 시각(한국)"];

const kst = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const kstText = (v: unknown) => {
  if (v === null || v === undefined || v === "") return "";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? "" : kst.format(d);
};

/** CSV 한 칸: 수식 주입 방지 후 따옴표로 감싸고 안의 따옴표는 두 번 */
export function csvCell(v: unknown): string {
  let t = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
}

export function inquiryExportError(s: InquirySearch & { status?: string | null }): string | null {
  if (!s.from || !s.to) return "내보낼 접수 기간(시작일·끝일)을 골라 주세요.";
  const e = inquirySearchError(s);
  if (e) return e;
  if (s.status && !isPublicInquiryStatus(s.status)) return "알 수 없는 상담 상태입니다.";
  return null;
}

export async function exportAdminPublicInquiriesCsv(
  s: InquirySearch & { status?: PublicInquiryStatus | null },
): Promise<Result<{ csv: string; count: number; filename: string }>> {
  const err = inquiryExportError(s);
  if (err) return fail("VALIDATION", err);
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_export_public_inquiries", {
    p_from: s.from,
    p_to: s.to,
    p_q: (s.q ?? "").trim() || null,
    p_status: s.status ?? null,
  });
  if (error) {
    const m = error.message ?? "";
    if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
    const v = /^\s*VALIDATION:\s*(.+)$/s.exec(m);
    if (v && /[가-힣]/.test(v[1]!)) return fail("VALIDATION", v[1]!.trim().replace(/([^.])$/, "$1."));
    console.error("[exportAdminPublicInquiriesCsv]", error.code ?? "UNKNOWN");
    return fail("ERROR", "공개 상담을 내보내지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const lines = [CSV_HEAD.map(csvCell).join(",")];
  for (const r of rows) {
    const services = Array.isArray(r.services) ? (r.services as unknown[]).map(String) : [];
    const st = String(r.status);
    lines.push(
      [
        r.ref_code,
        kstText(r.created_at),
        isPublicInquiryStatus(st) ? PUBLIC_INQUIRY_STATUS_LABELS[st] : st,
        r.company_name,
        r.contact_name,
        r.phone,
        services.map(serviceLabel).join(", "),
        r.other_service,
        r.message,
        r.reference_url,
        r.desired_timeline,
        r.budget_range,
        kstText(r.privacy_consent_at),
        r.consent_version,
        kstText(r.status_changed_at),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return ok({ csv: `\uFEFF${lines.join("\r\n")}\r\n`, count: rows.length, filename: `nadaum-inquiries-${s.from}_${s.to}.csv` });
}
