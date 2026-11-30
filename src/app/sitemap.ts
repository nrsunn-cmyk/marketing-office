import type { MetadataRoute } from "next";
import { BRAND_SEARCH_INDEXABLE } from "./_components/nadaum-brand/brand-seo";
import { siteUrl } from "@/server/env";

export default function sitemap(): MetadataRoute.Sitemap {
  return BRAND_SEARCH_INDEXABLE ? [{ url: new URL("/", siteUrl()).href }] : [];
}
