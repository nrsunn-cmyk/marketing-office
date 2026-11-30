import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ indexable: false }));
vi.mock("./_components/nadaum-brand/brand-seo", () => ({
  get BRAND_SEARCH_INDEXABLE() { return state.indexable; },
}));
vi.mock("@/server/env", () => ({ siteUrl: () => "https://example.com" }));

import robots from "./robots";
import sitemap from "./sitemap";

describe("공개 홈페이지 검색 노출", () => {
  it("비공개 준비 중에는 사이트맵에 주소를 넣지 않고 검색 엔진이 noindex를 읽을 수 있다", () => {
    state.indexable = false;
    expect(robots()).toEqual({ rules: { userAgent: "*", allow: "/" } });
    expect(sitemap()).toEqual([]);
  });

  it("공개를 허용하면 사이트맵을 안내하고 공개 홈 주소만 넣는다", () => {
    state.indexable = true;
    expect(robots().sitemap).toBe("https://example.com/sitemap.xml");
    expect(sitemap()).toEqual([{ url: "https://example.com/" }]);
  });
});
