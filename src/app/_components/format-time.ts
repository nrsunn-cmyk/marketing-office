/**
 * 업무실 시간대 기준 날짜·시각 표시 (UI-TIME-01).
 * 서버에서 그리는 화면은 서버 시간대(Vercel은 UTC)를 따르므로, 시간대를 꼭 넘겨서 표시한다.
 * 표시 모양은 기존 toLocaleString("ko-KR")와 같다(예: 2026. 11. 16. 오전 1:19:00).
 */
export function formatDateTimeIn(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleString("ko-KR", { timeZone });
}

/**
 * 짧은 날짜(UX-SCENARIO-AUDIT-06 D2, AGY 확정 msg_ef5e1d8e8e87): 올해면 "11월 28일", 앞선 해면 "2025년 11월 28일".
 * 올해인지도 업무실 시간대로 가린다(UTC 서버에서 1월 1일 새벽이 전년도로 보이지 않게).
 */
export function formatShortDateIn(iso: string, timeZone: string, now: Date = new Date()): string {
  const parts = (d: Date) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(d);
    const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
    return { y: get("year"), m: get("month"), d: get("day") };
  };
  const t = parts(new Date(iso));
  const md = `${t.m}월 ${t.d}일`;
  return t.y < parts(now).y ? `${t.y}년 ${md}` : md;
}
