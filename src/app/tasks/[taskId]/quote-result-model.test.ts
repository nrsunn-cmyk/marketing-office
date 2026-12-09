import { describe, expect, it } from "vitest";
import { QUOTE_RESULT_COPY, readQuoteResult } from "./quote-result-model";

/** task_c7fd2ea68c3d: 견적 초안·합계는 형식이 맞을 때만 읽는다 */
const form = {
  taxMode: "EXCLUSIVE",
  taxRateBasisPoints: 1000,
  issueDate: "2026-12-09",
  validUntil: null,
  paymentTerms: null,
  notes: null,
  items: [{ id: "a", name: "로고", description: null, quantityHundredths: 100, unitPriceWon: 10000, freeItemConfirmed: false, zeroAmountConfirmed: false }],
};
const good = { form, totals: { subtotalWon: 10000, taxWon: 1000, totalWon: 11000, isFinalizable: true }, customer: { name: "꽃집" } };

describe("견적 결과 형식 검사", () => {
  it("정상 초안은 form·totals 를 돌려준다", () => {
    const r = readQuoteResult(good);
    expect(r?.form.items[0].name).toBe("로고");
    expect(r?.totals).toEqual({ totalWon: 11000, isFinalizable: true });
  });

  it("옛 형식·깨진 값은 null", () => {
    for (const c of [
      { brief: "api" },
      {},
      null,
      "글자",
      { form: { items: "없음" }, totals: { totalWon: "만원" } },
      { ...good, totals: { totalWon: 11000 } },
      { ...good, form: { ...form, taxMode: "VAT" } },
      { ...good, form: { ...form, items: [{ id: "a", name: "로고" }] } },
    ]) {
      expect(readQuoteResult(c)).toBeNull();
    }
  });

  it("안내 문구 둘(작성 칸, 확정 칸)", () => {
    expect(QUOTE_RESULT_COPY.unreadableForm).toContain("빈 양식으로 열었습니다");
    expect(QUOTE_RESULT_COPY.unreadableFinal).toContain("확정할 수 없습니다");
  });
});
