import { describe, expect, it } from "vitest";
import { formatShortDateIn } from "./format-time";

describe("짧은 날짜 (UX-SCENARIO-AUDIT-06 D2)", () => {
  const now = new Date("2026-11-28T03:00:00.000Z"); // KST 11월 28일 정오
  it("올해는 'M월 D일'", () => {
    expect(formatShortDateIn("2026-11-28T01:00:00.000Z", "Asia/Seoul", now)).toBe("11월 28일");
    expect(formatShortDateIn("2026-03-05T00:00:00.000Z", "Asia/Seoul", now)).toBe("3월 5일");
  });
  it("앞선 해는 'YYYY년 M월 D일'", () => {
    expect(formatShortDateIn("2025-12-31T00:00:00.000Z", "Asia/Seoul", now)).toBe("2025년 12월 31일");
  });
  it("날짜와 해는 업무실 시간대로 가린다(UTC 12월 31일 16시 = KST 1월 1일)", () => {
    const jan1 = new Date("2027-01-01T03:00:00.000Z");
    expect(formatShortDateIn("2026-12-31T16:00:00.000Z", "Asia/Seoul", jan1)).toBe("1월 1일");
    expect(formatShortDateIn("2026-12-31T14:00:00.000Z", "Asia/Seoul", jan1)).toBe("2026년 12월 31일");
  });
});
