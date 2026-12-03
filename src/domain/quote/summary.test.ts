import { describe, expect, it } from "vitest";
import { isCalendarDay, summarizeFinalQuotes, type FinalQuoteRow } from "./summary";

let seq = 0;
const row = (r: Partial<FinalQuoteRow> & Pick<FinalQuoteRow, "quoteId">): FinalQuoteRow => ({
  versionId: `v${String(++seq).padStart(4, "0")}`,
  quoteNumber: `Q-${r.quoteId}`,
  clientId: null,
  customerName: "가나상사",
  totalWon: 110_000,
  issueDate: "2026-11-10",
  createdAt: "2026-11-10T01:00:00Z",
  ...r,
});
const TZ = { timezone: "Asia/Seoul" };

describe("ADM-E1 확정 견적 금액 현황 집계", () => {
  it("빈 목록이면 0", () => {
    expect(summarizeFinalQuotes([], TZ)).toEqual({ count: 0, totalWon: 0, byMonth: [], byCustomer: [] });
  });

  it("같은 견적을 다시 확정하면 마지막 판만 센다(입력 순서와 무관)", () => {
    const old = row({ quoteId: "a", totalWon: 100_000, createdAt: "2026-11-10T01:00:00Z" });
    const neu = row({ quoteId: "a", totalWon: 150_000, createdAt: "2026-11-12T01:00:00Z" });
    for (const rows of [[old, neu], [neu, old]]) {
      const s = summarizeFinalQuotes(rows, TZ);
      expect([s.count, s.totalWon]).toEqual([1, 150_000]);
    }
  });

  it("C16 같은 시각 두 판은 판 ID 큰 쪽(입력 순서와 무관)", () => {
    const a = row({ quoteId: "a", versionId: "v-a", totalWon: 1 });
    const b = row({ quoteId: "a", versionId: "v-b", totalWon: 2 });
    expect(summarizeFinalQuotes([a, b], TZ).totalWon).toBe(2);
    expect(summarizeFinalQuotes([b, a], TZ).totalWon).toBe(2);
  });

  it("월별은 월 오름차순, 고객별은 합계 큰 순", () => {
    const s = summarizeFinalQuotes(
      [
        row({ quoteId: "a", clientId: "c1", customerName: "가나상사", totalWon: 100, issueDate: "2026-12-01" }),
        row({ quoteId: "b", clientId: "c2", customerName: "다라식당", totalWon: 300, issueDate: "2026-11-30" }),
        row({ quoteId: "c", clientId: "c1", customerName: "가나상사", totalWon: 50, issueDate: "2026-11-01" }),
      ],
      TZ,
    );
    expect(s.byMonth).toEqual([
      { month: "2026-11", count: 2, totalWon: 350 },
      { month: "2026-12", count: 1, totalWon: 100 },
    ]);
    expect(s.byCustomer).toEqual([
      { key: "client:c2", clientId: "c2", name: "다라식당", count: 1, totalWon: 300 },
      { key: "client:c1", clientId: "c1", name: "가나상사", count: 2, totalWon: 150 },
    ]);
    expect([s.count, s.totalWon]).toEqual([3, 450]);
  });

  it("C13 같은 고객 ID면 이름이 바뀌어도 한 묶음, 표시 이름은 가장 최근 판", () => {
    const s = summarizeFinalQuotes(
      [
        row({ quoteId: "a", clientId: "c1", customerName: "옛이름", createdAt: "2026-11-01T00:00:00Z", totalWon: 1 }),
        row({ quoteId: "b", clientId: "c1", customerName: "새이름", createdAt: "2026-11-20T00:00:00Z", totalWon: 2 }),
      ],
      TZ,
    );
    expect(s.byCustomer).toEqual([{ key: "client:c1", clientId: "c1", name: "새이름", count: 2, totalWon: 3 }]);
  });

  it("C12 이름 없음은 실제 이름 「이름 없음」·「(이름 없음)」과 섞이지 않는다", () => {
    const s = summarizeFinalQuotes(
      [
        row({ quoteId: "a", customerName: "  ", totalWon: 1 }),
        row({ quoteId: "b", customerName: null, totalWon: 1 }),
        row({ quoteId: "c", customerName: "이름 없음", totalWon: 1 }),
        row({ quoteId: "d", customerName: "(이름 없음)", totalWon: 1 }),
      ],
      TZ,
    );
    const keys = s.byCustomer.map((g) => [g.key, g.name, g.count]);
    expect(keys).toContainEqual(["unnamed", null, 2]);
    expect(keys).toContainEqual(["name:이름 없음", "이름 없음", 1]);
    expect(keys).toContainEqual(["name:(이름 없음)", "(이름 없음)", 1]);
    const tie = summarizeFinalQuotes([row({ quoteId: "a", customerName: null, totalWon: 5 }), row({ quoteId: "b", customerName: "하", totalWon: 5 })], TZ);
    expect(tie.byCustomer.map((g) => g.key)).toEqual(["name:하", "unnamed"]);
  });

  it("고객 ID가 같으면 이름이 달라도 한 묶음, ID가 다르면 이름이 같아도 따로", () => {
    const s = summarizeFinalQuotes(
      [
        row({ quoteId: "a", clientId: "c1", customerName: "같은이름" }),
        row({ quoteId: "b", clientId: "c2", customerName: "같은이름" }),
        row({ quoteId: "c", clientId: null, customerName: "같은이름" }),
      ],
      TZ,
    );
    expect(s.byCustomer.map((g) => g.key).sort()).toEqual(["client:c1", "client:c2", "name:같은이름"]);
  });

  it("기간은 작성일 기준, 양 끝 포함", () => {
    const rows = ["2026-10-31", "2026-11-01", "2026-11-30", "2026-12-01"].map((d, i) => row({ quoteId: `q${i}`, issueDate: d, totalWon: 1 }));
    const s = summarizeFinalQuotes(rows, { ...TZ, from: "2026-11-01", to: "2026-11-30" });
    expect(s.count).toBe(2);
    expect(s.byMonth).toEqual([{ month: "2026-11", count: 2, totalWon: 2 }]);
  });

  it("마지막 판이 기간 밖이면 앞 판이 기간 안이어도 빠진다", () => {
    const s = summarizeFinalQuotes(
      [
        row({ quoteId: "a", issueDate: "2026-11-05", createdAt: "2026-11-05T00:00:00Z" }),
        row({ quoteId: "a", issueDate: "2026-12-02", createdAt: "2026-12-02T00:00:00Z" }),
      ],
      { ...TZ, from: "2026-11-01", to: "2026-11-30" },
    );
    expect(s.count).toBe(0);
  });

  it("C10 작성일이 없으면 확정 시각을 업무실 시간대 날짜로 바꾼다", () => {
    const r = row({ quoteId: "a", issueDate: null, createdAt: "2026-11-30T15:30:00Z" });
    expect(summarizeFinalQuotes([r], TZ).byMonth[0].month).toBe("2026-12");
    expect(summarizeFinalQuotes([r], { timezone: "America/Los_Angeles" }).byMonth[0].month).toBe("2026-11");
    expect(summarizeFinalQuotes([r], { timezone: "UTC" }).byMonth[0].month).toBe("2026-11");
  });

  it("C6 시작일이 종료일보다 늦으면 거절, 같은 날은 허용", () => {
    expect(() => summarizeFinalQuotes([], { ...TZ, from: "2026-12-01", to: "2026-11-30" })).toThrow("시작일이 종료일보다 늦습니다");
    expect(summarizeFinalQuotes([row({ quoteId: "a", issueDate: "2026-11-30" })], { ...TZ, from: "2026-11-30", to: "2026-11-30" }).count).toBe(1);
  });

  it("C7 달력에 없는 날짜·모양이 다른 날짜는 거절", () => {
    for (const d of ["2026-13-01", "2026-02-30", "2026-02-29", "2026-00-10", "2026/11/01", "2026-1-01", ""]) {
      expect(isCalendarDay(d)).toBe(false);
    }
    for (const d of ["2028-02-29", "2026-12-31", "2026-01-01"]) expect(isCalendarDay(d)).toBe(true);
    expect(() => summarizeFinalQuotes([], { ...TZ, from: "2026-02-30" })).toThrow("달력에 없는 날짜");
    expect(() => summarizeFinalQuotes([], { ...TZ, to: "2026-13-01" })).toThrow("달력에 없는 날짜");
  });

  it("C15 큰 금액은 정확히 더하고, 안전 정수를 넘으면 멈춘다", () => {
    const big = 4_000_000_000_000_000; // 4천조 원
    expect(summarizeFinalQuotes([row({ quoteId: "a", totalWon: big }), row({ quoteId: "b", totalWon: big })], TZ).totalWon).toBe(8_000_000_000_000_000);
    expect(() =>
      summarizeFinalQuotes([row({ quoteId: "a", totalWon: big }), row({ quoteId: "b", totalWon: big }), row({ quoteId: "c", totalWon: big })], TZ),
    ).toThrow("너무 커서");
    expect(() => summarizeFinalQuotes([row({ quoteId: "a", totalWon: -1 })], TZ)).toThrow("올바르지 않습니다");
  });
});
