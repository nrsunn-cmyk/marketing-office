import { describe, expect, it } from "vitest";
import { matchFilter } from "./works-filter";

describe("FLOW-B-FE-01 관리자 결과물 공개 상태 필터", () => {
  it("동의 대기 = 초안이면서 유효 동의 없음, 나머지는 상태 그대로", () => {
    const draftNo = { status: "draft" as const, hasValidConsent: false };
    const draftOk = { status: "draft" as const, hasValidConsent: true };
    const pub = { status: "published" as const, hasValidConsent: true };
    expect(matchFilter(draftNo, "waiting")).toBe(true);
    expect(matchFilter(draftOk, "waiting")).toBe(false);
    expect(matchFilter(draftOk, "draft")).toBe(true);
    expect(matchFilter(pub, "published")).toBe(true);
    expect(matchFilter(pub, "withdrawn")).toBe(false);
    expect(matchFilter(pub, "all")).toBe(true);
  });
});
