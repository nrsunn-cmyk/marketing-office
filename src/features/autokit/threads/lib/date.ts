/** 예약 시각 칸(datetime-local)용. 서버 시간대와 상관없이 한국 시각으로 바꾼다. */
export function toDatetimeLocalValue(iso: string | null): string {
  return iso ? new Date(new Date(iso).getTime() + 9 * 3_600_000).toISOString().slice(0, 16) : "";
}
