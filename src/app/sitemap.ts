import type { MetadataRoute } from "next";

/**
 * 앱의 공개 주소 설정(NEXT_PUBLIC_SITE_URL)이 검색 파일에 써도 되는 주소인지 확인한다.
 * https 이고 로컬 호스트가 아니어야 한다. 아니면 null(주소를 지어내지 않고, localhost 기본값으로 대체하지 않는다).
 */
export function trustedSiteUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost")) return null;
  return u.origin;
}

/**
 * /sitemap.xml (SEO-10-FOUNDATION-01). 공개 첫 화면(/) 한 곳만 싣는다. 로그인·업무실·관리자 화면은 싣지 않는다.
 * 믿을 수 있는 주소 설정이 없으면 빈 목록이다.
 * 이 파일은 색인 여부를 바꾸지 않는다. 색인은 BRAND_INDEXABLE(지금 false)과 화면의 noindex 가 정한다.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = trustedSiteUrl();
  if (!base) return [];
  return [{ url: `${base}/` }];
}
