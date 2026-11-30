import type { MetadataRoute } from "next";
import { BRAND_SEARCH_INDEXABLE } from "./_components/nadaum-brand/brand-seo";
import { siteUrl } from "@/server/env";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    ...(BRAND_SEARCH_INDEXABLE ? { sitemap: new URL("/sitemap.xml", siteUrl()).href } : {}),
  };
}
