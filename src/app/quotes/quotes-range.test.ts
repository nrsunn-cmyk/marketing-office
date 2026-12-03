import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUOTES_COPY, count, monthLabel, parseQuoteRange, won } from "./quotes-range";

describe("견적 현황 기간 검사 (FRONT-ADM-E1-UI-01)", () => {
  it("기간이 없으면 전체 기간", () => {
    expect(parseQuoteRange({})).toEqual({ ok: true, from: null, to: null });
    expect(parseQuoteRange({ from: " ", to: "" })).toEqual({ ok: true, from: null, to: null });
  });

  it("한쪽만, 같은 날, 정상 범위는 통과", () => {
    expect(parseQuoteRange({ from: "2026-01-01" })).toEqual({ ok: true, from: "2026-01-01", to: null });
    expect(parseQuoteRange({ to: "2026-12-31" })).toEqual({ ok: true, from: null, to: "2026-12-31" });
    expect(parseQuoteRange({ from: "2026-03-01", to: "2026-03-01" })).toEqual({ ok: true, from: "2026-03-01", to: "2026-03-01" });
    expect(parseQuoteRange({ from: ["2024-02-29", "x"] })).toEqual({ ok: true, from: "2024-02-29", to: null });
  });

  it.each([["2026-02-30"], ["2026-13-01"], ["2026-1-1"], ["abc"], ["2025-02-29"]])("없는 날짜·틀린 모양 %s 는 막는다", (bad) => {
    expect(parseQuoteRange({ from: bad })).toEqual({ ok: false, message: QUOTES_COPY.badDate, from: bad, to: "" });
    expect(parseQuoteRange({ to: bad })).toMatchObject({ ok: false, message: QUOTES_COPY.badDate });
  });

  it("시작일이 종료일보다 늦으면 막는다", () => {
    expect(parseQuoteRange({ from: "2026-03-02", to: "2026-03-01" })).toEqual({
      ok: false,
      message: QUOTES_COPY.reversed,
      from: "2026-03-02",
      to: "2026-03-01",
    });
  });

  it("금액·건수·월 표시", () => {
    expect(won(1234567)).toBe("1,234,567원");
    expect(won(0)).toBe("0원");
    expect(count(1200)).toBe("1,200건");
    expect(monthLabel("2026-03")).toBe("2026년 3월");
    expect(monthLabel("2026-12")).toBe("2026년 12월");
  });

  it("화면 문구에 「매출」을 제목·열 이름으로 쓰지 않는다", () => {
    for (const v of Object.values(QUOTES_COPY)) expect(v).not.toContain("매출");
    const page = readFileSync(join(process.cwd(), "src/app/quotes/page.tsx"), "utf8");
    expect(page).toContain("parseQuoteRange");
    expect(page).toContain("unstable_rethrow");
    // 이름 없는 고객은 name === null 일 때만 따로 표시한다(문자열 「이름 없음」 고객과 섞이지 않게)
    expect(page).toContain("c.name === null");
  });

  it("휴대폰 표 개선(N1 44px, N2 칸 이름 112px)은 견적 현황 화면 안에서만 적용한다", () => {
    const page = readFileSync(join(process.cwd(), "src/app/quotes/page.tsx"), "utf8");
    const css = readFileSync(join(process.cwd(), "src/app/quotes/quotes.module.css"), "utf8");
    expect(page.match(/\$\{styles\.table\} \$\{q\.cardTable\}/g)).toHaveLength(2);
    expect(css).toContain("grid-template-columns: 112px minmax(0, 1fr)");
    expect(css).toContain("min-height: 44px");
    // 모든 규칙이 cardTable 아래에만 있다(공용 .table 을 직접 고치지 않음)
    const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/^\s*[^@{}\s][^{}]*\{/gm) ?? [];
    expect(selectors.length).toBe(3);
    for (const sel of selectors) expect(sel).toContain("table.cardTable");
  });
});
