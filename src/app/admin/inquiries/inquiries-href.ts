import type { AdminPublicInquiryCursor } from "@/features/admin/server";
import type { PublicInquiryStatus } from "@/features/public-inquiries/contract";

/**
 * /admin/inquiries 주소 도우미(화면·서버 동작이 함께 쓴다). NADAUM-INQUIRY-DELETE-FRONT-01 에서 inquiries-view.tsx 밖으로 옮겼다
 * (서버 동작 파일이 화면 부품을 가져오지 않게).
 */

/** 커서는 '접수 시각|id' 한 값으로 주소에 싣는다(시각 글자는 받은 그대로 — 마이크로초 유지, Backend 계약 3-2) */
export function parseInquiryCursor(v: unknown): AdminPublicInquiryCursor | undefined {
  if (typeof v !== "string") return undefined;
  const i = v.lastIndexOf("|");
  if (i <= 0) return undefined;
  const beforeCreated = v.slice(0, i);
  const beforeId = v.slice(i + 1);
  return Number.isNaN(Date.parse(beforeCreated)) || !/^[0-9a-f-]{36}$/i.test(beforeId) ? undefined : { beforeCreated, beforeId };
}
export const cursorText = (c: AdminPublicInquiryCursor | null | undefined) => (c ? `${c.beforeCreated}|${c.beforeId}` : null);

/** 주소 만들기(상태·쪽·고른 상담, 삭제 직후 안내용 참조 번호) */
export function inquiriesHref(p: {
  status?: PublicInquiryStatus | null;
  before?: string | null;
  id?: string | null;
  deleted?: string | null;
  due?: boolean;
  /** ADM-A5 찾기 조건(due 보기에서는 싣지 않는다) */
  q?: string | null;
  from?: string | null;
  to?: string | null;
}): string {
  const q = new URLSearchParams();
  // ADM-A1 「오늘 연락할 상담」 보기(상태·쪽 거르기와 함께 쓰지 않는다)
  if (p.due) q.set("due", "1");
  if (p.status && !p.due) q.set("status", p.status);
  if (!p.due) {
    if (p.q) q.set("q", p.q);
    if (p.from) q.set("from", p.from);
    if (p.to) q.set("to", p.to);
  }
  if (p.before && !p.due) q.set("before", p.before);
  if (p.id) q.set("id", p.id);
  if (p.deleted) q.set("deleted", p.deleted);
  const s = q.toString();
  return s ? `/admin/inquiries?${s}` : "/admin/inquiries";
}
