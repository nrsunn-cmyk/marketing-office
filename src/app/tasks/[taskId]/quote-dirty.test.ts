import { describe, expect, it } from "vitest";
import { isQuoteDirty, QUOTE_FINALIZE_COPY } from "./quote-dirty";

describe("견적 저장하지 않은 변경 (UX-SCENARIO-AUDIT-07 Q1)", () => {
  it("저장한 입력과 같으면 변경 없음, 다르면 변경 있음", () => {
    const saved = JSON.stringify({ rows: [{ id: "r1", unitPrice: "10000" }] });
    expect(isQuoteDirty(saved, saved)).toBe(false);
    expect(isQuoteDirty(saved, JSON.stringify({ rows: [{ id: "r1", unitPrice: "12000" }] }))).toBe(true);
  });
  it("AGY 확정 문구", () => {
    expect(QUOTE_FINALIZE_COPY.unsaved).toBe("저장하지 않은 변경 사항이 있습니다. 먼저 초안을 저장한 뒤 확정해 주세요.");
  });
});
