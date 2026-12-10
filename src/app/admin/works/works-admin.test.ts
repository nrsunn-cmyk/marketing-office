import { describe, expect, it } from "vitest";
import { matchFilter, projectOptions } from "./works-filter";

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
  it("의뢰 고르기: 진행 종료는 빼고 완료된 의뢰가 앞, 접수번호·업체·결과물·단계", () => {
    const base = { inquiryId: "i", kind: "website", stageChangedAt: "", revision: 1, updatedAt: "", docsTotal: 0, docsReceived: 0, itemsTotal: 0, stale: false } as const;
    const out = projectOptions([
      { ...base, id: "a", refCode: "ND-1", companyName: "가", title: "홈페이지", stage: "in_progress" },
      { ...base, id: "b", refCode: "ND-2", companyName: "나", title: "로고", stage: "stopped" },
      { ...base, id: "c", refCode: "ND-3", companyName: "다", title: "상세", stage: "completed" },
    ]);
    expect(out.map((o) => o.id)).toEqual(["c", "a"]);
    expect(out[0]!.label).toBe("ND-3 · 다 · 상세 (완료)");
  });
});
