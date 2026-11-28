import { describe, expect, it } from "vitest";
import { parseWon } from "@/domain/quote/parse";
import { budgetInputValue, PROJECT_EDIT_COPY } from "./project-edit-copy";

describe("프로젝트 정보 고치기 (UX-SCENARIO-AUDIT-06 D1)", () => {
  it("AGY 확정 접힘 제목", () => {
    expect(PROJECT_EDIT_COPY.summary).toBe("프로젝트 정보 고치기");
  });
  it("예산 처음 값은 쉼표 넣은 숫자, 서버 해석과 왕복하면 같은 값", () => {
    expect(budgetInputValue(null)).toBe("");
    expect(budgetInputValue(0)).toBe("0");
    expect(budgetInputValue(1234567)).toBe("1,234,567");
    for (const n of [0, 500, 1234567, 3_000_000_000]) expect(parseWon(budgetInputValue(n))).toEqual({ ok: true, value: n });
  });
});
