/**
 * ADM-E1 확정 견적 금액 현황: 확정 견적을 월별·고객별로 모은다(읽기 전용 계산).
 * 견적에는 취소 상태가 없어 이 값은 「매출」이 아니라 「확정 견적 금액」이다(사업 정의 확정 전까지 이 이름만 쓴다).
 */

/** quote_versions 한 줄(확정할 때마다 한 줄 생긴다) */
export interface FinalQuoteRow {
  /** quote_versions.id: 같은 시각 두 판의 순서를 정하는 데만 쓴다 */
  versionId: string;
  quoteId: string;
  quoteNumber: string;
  /** 프로젝트의 고객 ID. 자체 프로젝트는 null */
  clientId: string | null;
  /** 확정 때 고정된 고객 이름(customer_snapshot.name) */
  customerName: string | null;
  totalWon: number;
  issueDate: string | null;
  createdAt: string;
}

export interface QuoteMonthGroup {
  month: string;
  count: number;
  totalWon: number;
}

export interface QuoteCustomerGroup {
  /** 내부 묶음 키: `client:<ID>` / `name:<이름>` / `unnamed`. 화면 표시용이 아니다 */
  key: string;
  clientId: string | null;
  /** 이 묶음의 가장 최근 확정 판 고객 이름. 이름이 없으면 null(화면이 「이름 없음」 등으로 표시) */
  name: string | null;
  count: number;
  totalWon: number;
}

export interface QuoteSummary {
  count: number;
  totalWon: number;
  /** 월(YYYY-MM) 오름차순 */
  byMonth: QuoteMonthGroup[];
  /** 합계 큰 순, 같으면 이름 순(이름 없음은 뒤), 그다음 키 순 */
  byCustomer: QuoteCustomerGroup[];
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 달력에 있는 YYYY-MM-DD 인지(2026-02-30·2026-13-01 거절) */
export function isCalendarDay(s: string): boolean {
  const m = DAY.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return (
    d.getUTCFullYear() === +m[1] &&
    d.getUTCMonth() === +m[2] - 1 &&
    d.getUTCDate() === +m[3]
  );
}

/** 확정 시각을 업무실 시간대 날짜(YYYY-MM-DD)로 바꾼다 */
function dayIn(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

/** 나중에 확정된 판인지. 같은 시각이면 판 ID 큰 쪽(정해진 순서일 뿐 의미는 없다) */
function isLater(a: FinalQuoteRow, b: FinalQuoteRow): boolean {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  return ta !== tb ? ta > tb : a.versionId > b.versionId;
}

function addSafe(a: number, b: number): number {
  const s = a + b;
  if (!Number.isSafeInteger(s))
    throw new Error("금액 합계가 너무 커서 정확히 계산할 수 없습니다.");
  return s;
}

/**
 * 견적마다 마지막으로 확정한 판만 센다(다시 확정하면 앞 판을 대신한다).
 * 기준 날짜는 작성일, 없으면 확정 시각의 업무실 날짜. from·to(YYYY-MM-DD, 둘 다 포함)는 마지막 판의 그 날짜로 거른다.
 * 고객은 고객 ID로 묶고, ID가 없으면 이름으로, 이름도 없으면 「이름 없음」 한 묶음으로 둔다(실제 이름과 섞이지 않는다).
 */
export function summarizeFinalQuotes(
  rows: FinalQuoteRow[],
  opts: { timezone: string; from?: string | null; to?: string | null },
): QuoteSummary {
  const { from, to } = opts;
  for (const d of [from, to])
    if (d && !isCalendarDay(d)) throw new Error(`달력에 없는 날짜입니다: ${d}`);
  if (from && to && from > to) throw new Error("시작일이 종료일보다 늦습니다.");

  const latest = new Map<string, FinalQuoteRow>();
  for (const r of rows) {
    const prev = latest.get(r.quoteId);
    if (!prev || isLater(r, prev)) latest.set(r.quoteId, r);
  }

  const months = new Map<string, QuoteMonthGroup>();
  const customers = new Map<string, QuoteCustomerGroup>();
  const nameAt = new Map<string, FinalQuoteRow>();
  let count = 0;
  let totalWon = 0;
  for (const r of latest.values()) {
    const day =
      r.issueDate && isCalendarDay(r.issueDate)
        ? r.issueDate
        : dayIn(r.createdAt, opts.timezone);
    if ((from && day < from) || (to && day > to)) continue;
    const won = Number(r.totalWon);
    if (!Number.isSafeInteger(won) || won < 0)
      throw new Error(`견적 금액이 올바르지 않습니다: ${r.quoteNumber}`);
    count += 1;
    totalWon = addSafe(totalWon, won);

    const month = day.slice(0, 7);
    const m = months.get(month) ?? { month, count: 0, totalWon: 0 };
    m.count += 1;
    m.totalWon = addSafe(m.totalWon, won);
    months.set(month, m);

    const name = r.customerName?.trim() || null;
    const key = r.clientId
      ? `client:${r.clientId}`
      : name
        ? `name:${name}`
        : "unnamed";
    const c = customers.get(key) ?? {
      key,
      clientId: r.clientId,
      name,
      count: 0,
      totalWon: 0,
    };
    c.count += 1;
    c.totalWon = addSafe(c.totalWon, won);
    // 같은 고객 ID 안에서 이름이 바뀌었으면 가장 최근 판의 이름을 보여 준다
    const at = nameAt.get(key);
    if (!at || isLater(r, at)) {
      c.name = name;
      nameAt.set(key, r);
    }
    customers.set(key, c);
  }

  return {
    count,
    totalWon,
    byMonth: [...months.values()].sort((a, b) =>
      a.month.localeCompare(b.month),
    ),
    byCustomer: [...customers.values()].sort(
      (a, b) =>
        b.totalWon - a.totalWon ||
        (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) ||
        (a.name ?? "").localeCompare(b.name ?? "", "ko") ||
        a.key.localeCompare(b.key),
    ),
  };
}
