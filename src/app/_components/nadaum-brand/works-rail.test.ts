import { describe, expect, it } from "vitest";
import type { PublicCase } from "@/features/showcase/contract";
import { PORTFOLIO_ITEMS, caseToPortfolioItem, contactHref, hasVerifiedWorks, railItems } from "./portfolio-data";

const base: PublicCase = {
  slug: "acme-home", category: "website", title: "합성 사례", tagline: "한 줄", summary: "요약",
  industry: "B2B 제조", period: null, deliverables: ["반응형 홈페이지"], liveUrl: "https://example.com",
  presetServices: ["홈페이지 제작", "없는 서비스"], presetOther: null,
  coverUrl: "https://x.supabase.co/storage/v1/object/public/public-cases/a/cover.webp", coverAlt: "표지", gallery: [], publishedAt: "2026-12-10T00:00:00Z",
};

describe("FLOW-B-FE-01 레일: DB 공개 사례 + 콘셉트", () => {
  it("실제 사례는 verified·상세 주소·폼에 있는 서비스만", () => {
    const i = caseToPortfolioItem(base)!;
    expect(i).toMatchObject({ kind: "verified", href: "/works/acme-home", categoryLabel: "홈페이지 제작", presetServices: ["홈페이지 제작"], liveUrl: "https://example.com" });
  });
  it("표지 사진 없는 사례·http 주소는 그리지 않는다", () => {
    expect(caseToPortfolioItem({ ...base, coverUrl: null })).toBeNull();
    expect(caseToPortfolioItem({ ...base, liveUrl: "http://example.com" })!.liveUrl).toBeUndefined();
  });
  it("순서는 실제 사례 앞, 콘셉트 뒤 / 못 읽으면(null)·0건이면 콘셉트만", () => {
    const r = railItems([base]);
    expect(r[0]!.kind).toBe("verified");
    expect(r.slice(1)).toEqual([...PORTFOLIO_ITEMS]);
    expect(railItems(null)).toEqual([...PORTFOLIO_ITEMS]);
    expect(hasVerifiedWorks(railItems([]))).toBe(false);
  });
  it("상세 → 홈 상담 주소에 서비스를 싣는다(없으면 #contact 만)", () => {
    expect(contactHref(["홈페이지 제작"], "AI 음악")).toBe("/?service=%ED%99%88%ED%8E%98%EC%9D%B4%EC%A7%80+%EC%A0%9C%EC%9E%91&other=AI+%EC%9D%8C%EC%95%85#contact");
    expect(contactHref([])).toBe("/#contact");
  });
});
