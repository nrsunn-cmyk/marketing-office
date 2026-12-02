import { describe, expect, it } from "vitest";
import { confirmMatches } from "./danger-zone";

/** ADM-B2-PURGE-01 위험 구역 확인 문구: 앞뒤 공백 무시, 이메일은 대소문자 무시, 「영구 삭제」는 정확히 */
describe("confirmMatches", () => {
  it("이메일(대소문자 무시)", () => {
    expect(confirmMatches(" Owner@Example.test ", "owner@example.test", true)).toBe(true);
    expect(confirmMatches("owner@example.tes", "owner@example.test", true)).toBe(false);
    expect(confirmMatches("", "", true)).toBe(false);
  });
  it("영구 삭제(정확히)", () => {
    expect(confirmMatches("영구 삭제", "영구 삭제", false)).toBe(true);
    expect(confirmMatches("영구삭제", "영구 삭제", false)).toBe(false);
    expect(confirmMatches("삭제", "영구 삭제", false)).toBe(false);
  });
});
