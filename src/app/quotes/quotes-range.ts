import { isCalendarDay } from "@/domain/quote/summary";

/** 견적 현황 화면 문구(ADM-E1). 매출 정의 전이라 「매출」을 쓰지 않는다(Master msg_c2175d72e9fa). 최종 문구는 AGY 결정 */
export const QUOTES_COPY = {
  title: "확정 견적 현황",
  basis: "견적마다 마지막 확정 판만 셉니다. 기준 날짜는 견적 작성일(없으면 확정한 날)입니다.",
  badDate: "날짜는 달력에 있는 날짜로 넣어 주세요(예: 2026-01-31).",
  reversed: "시작일이 종료일보다 늦습니다. 날짜를 바꿔 주세요.",
  unnamed: "(고객 이름 없음)",
} as const;

export type QuoteRange =
  | { ok: true; from: string | null; to: string | null }
  | { ok: false; message: string; from: string; to: string };

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).trim();
}

/** 주소의 from·to 를 집계 전에 검사한다. 집계 함수가 throw 하는 값(없는 날짜, 날짜 역전)은 여기서 먼저 막는다 */
export function parseQuoteRange(params: Record<string, string | string[] | undefined>): QuoteRange {
  const from = one(params.from);
  const to = one(params.to);
  if ((from && !isCalendarDay(from)) || (to && !isCalendarDay(to))) return { ok: false, message: QUOTES_COPY.badDate, from, to };
  if (from && to && from > to) return { ok: false, message: QUOTES_COPY.reversed, from, to };
  return { ok: true, from: from || null, to: to || null };
}

export const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
export const count = (n: number) => `${n.toLocaleString("ko-KR")}건`;
/** "2026-03" → "2026년 3월" */
export const monthLabel = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월`;
