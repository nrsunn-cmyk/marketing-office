"use server";

import { requireProgramAccess } from "@/features/autokit/shared/access";
import { createClient } from "@/features/autokit/shared/supabase";

/** 원본은 화면이 DB를 바로 읽었다. 이 앱은 브라우저에 DB 연결을 두지 않으므로 서버에서 대신 읽는다(RLS 그대로). */
async function open() {
  const user = await requireProgramAccess();
  return { user, sb: await createClient() };
}

export async function listCategories() {
  const { sb } = await open();
  const { data } = await sb.from("autokit_blog_categories").select("id, name, slug").order("sort_order").order("id");
  return data ?? [];
}

export async function listCandidates() {
  const { sb } = await open();
  const { data } = await sb.from("autokit_blog_candidates").select("*").order("created_at", { ascending: false });
  return data ?? [];
}

export async function moveCandidates(ids: string[], categoryId: number | null): Promise<string | null> {
  const { sb } = await open();
  const { error } = await sb.from("autokit_blog_candidates").update({ category_id: categoryId }).in("id", ids.slice(0, 500));
  return error ? "카테고리를 바꾸지 못했습니다." : null;
}

const PER_PAGE = 9;
export async function listPosts(page: number, categorySlug: string | null, query: string) {
  const { sb } = await open();
  const from = (Math.max(1, Math.floor(page) || 1) - 1) * PER_PAGE;
  const cats = "autokit_blog_post_categories(autokit_blog_categories(id, name, slug))";
  // 카테고리로 거를 때도 글에 붙은 카테고리는 모두 보여 준다
  let q = categorySlug
    ? sb.from("autokit_blog_posts").select(`id, title, excerpt, published_at, reading_minutes, ${cats}, hit:autokit_blog_post_categories!inner(autokit_blog_categories!inner(slug))`, { count: "exact" }).eq("hit.autokit_blog_categories.slug", categorySlug)
    : sb.from("autokit_blog_posts").select(`id, title, excerpt, published_at, reading_minutes, ${cats}`, { count: "exact" });
  if (query.trim()) q = q.ilike("title", `%${query.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&")}%`);
  const { data, count } = await q.order("published_at", { ascending: false }).range(from, from + PER_PAGE - 1);
   
  const posts = (data ?? []).map(({ autokit_blog_post_categories: pc, hit: _, ...p }: any) => ({ ...p, categories: pc.map((x: any) => x.autokit_blog_categories).filter(Boolean) }));
  return { posts, total: count ?? 0 };
}

export async function loadDashboard() {
  const { sb } = await open();
  const [posts, candidates, categories] = await Promise.all([
    sb.from("autokit_blog_posts").select("id, title, published_at, created_at", { count: "exact" }).order("created_at", { ascending: false }).limit(5),
    sb.from("autokit_blog_candidates").select("id, title, keywords", { count: "exact" }).order("created_at", { ascending: false }).limit(3),
    sb.from("autokit_blog_categories").select("id", { count: "exact", head: true }),
  ]);
  return { posts: posts.data ?? [], postCount: posts.count ?? 0, candidates: candidates.data ?? [], candidateCount: candidates.count ?? 0, categoryCount: categories.count ?? 0 };
}
