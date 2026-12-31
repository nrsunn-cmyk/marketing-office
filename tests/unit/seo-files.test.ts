import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * SEO-10-FOUNDATION-01(주인님 범위 msg_df9ea36ce452): /robots.txt·/sitemap.xml.
 * - robots: Allow / + 보호 경로 10개 차단. Sitemap 줄은 믿을 수 있는 https 공개 주소일 때만.
 * - sitemap: 같은 조건에서 / 한 항목, 아니면 빈 목록. 주소를 지어내지 않는다.
 * - 색인 정책: 공개 홈만 켬(BRAND_INDEXABLE=true, SEARCH-OPEN-02).
 */
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function load(site: string) {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", site);
  vi.resetModules();
  const robots = (await import("@/app/robots")).default;
  const sitemap = (await import("@/app/sitemap")).default;
  return { robots, sitemap };
}

const DISALLOW = ["/admin", "/workspace", "/clients", "/projects", "/settings", "/setup", "/results", "/assets", "/quotes", "/api"];

describe("검색 파일", () => {
  it("색인 정책 BRAND_INDEXABLE 은 켬(공개 홈만)", async () => {
    const { BRAND_INDEXABLE } = await import("@/app/_components/nadaum-brand/brand-copy");
    expect(BRAND_INDEXABLE).toBe(true);
  });

  it("믿을 수 있는 https 주소 → robots Allow / + 보호 경로 10개 차단 + Sitemap 줄, sitemap 은 / 한 항목", async () => {
    const { robots, sitemap } = await load("https://example.com/");
    expect(robots()).toEqual({ rules: { userAgent: "*", allow: "/", disallow: DISALLOW }, sitemap: "https://example.com/sitemap.xml" });
    expect(sitemap()).toEqual([{ url: "https://example.com/" }]);
  });

  for (const site of ["", "   ", "http://example.com", "https://localhost:3000", "https://127.0.0.1", "https://[::1]", "https://a.localhost", "주소 아님"]) {
    it(`주소 설정 "${site}" → Sitemap 줄 생략·sitemap 빈 목록, 차단 규칙은 그대로`, async () => {
      const { robots, sitemap } = await load(site);
      expect(robots()).toEqual({ rules: { userAgent: "*", allow: "/", disallow: DISALLOW } });
      expect(sitemap()).toEqual([]);
    });
  }
});
