import type { MetadataRoute } from "next";
import { trustedSiteUrl } from "./sitemap";

/**
 * 로그인해야 쓰는 화면·관리자·API. 검색 로봇이 수집하지 않도록 robots 에서 막는다(주인님 범위 msg_df9ea36ce452).
 * 각 화면은 따로 로그인 확인(proxy)과 루트 layout 의 noindex 도 그대로 가진다.
 */
export const ROBOTS_DISALLOW = ["/admin", "/workspace", "/clients", "/projects", "/settings", "/setup", "/results", "/assets", "/quotes", "/api"];

/**
 * /robots.txt (SEO-10-FOUNDATION-01).
 * - 공개 홈 수집은 허용(Allow: /)하고 보호 경로만 막는다.
 * - 이 파일은 색인 여부를 바꾸지 않는다. 색인은 BRAND_INDEXABLE(지금 false)과 각 화면의 noindex 가 정한다.
 * - Sitemap 줄은 믿을 수 있는 주소 설정(NEXT_PUBLIC_SITE_URL, https·공개 호스트)이 있을 때만 쓴다. 없으면 줄을 뺀다(주소를 지어내지 않음).
 */
export default function robots(): MetadataRoute.Robots {
  const base = trustedSiteUrl();
  return {
    rules: { userAgent: "*", allow: "/", disallow: ROBOTS_DISALLOW },
    ...(base ? { sitemap: `${base}/sitemap.xml` } : {}),
  };
}
