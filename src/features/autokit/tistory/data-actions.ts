"use server";

import { requireProgramAccess } from "@/features/autokit/shared/access";
import { createClient } from "@/features/autokit/shared/supabase";

/** 원본은 화면이 DB를 바로 읽었다. 이 앱은 브라우저에 DB 연결을 두지 않으므로 서버에서 대신 읽는다(RLS 그대로). */
async function open() {
  const user = await requireProgramAccess();
  return { user, sb: await createClient() };
}

/** 원본 화면의 supabase.auth.getUser() 대신(utils/supabase/client.ts). */
export async function whoami() {
  const { user } = await open();
  return { id: user.id, email: user.email ?? null };
}

export async function listCategories() {
  const { sb } = await open();
  const { data } = await sb.from("autokit_tistory_categories").select("id, name, slug").order("sort_order").order("id");
  return data ?? [];
}

export async function listCandidates() {
  const { sb } = await open();
  const { data } = await sb.from("autokit_tistory_candidates").select("*").order("created_at", { ascending: false });
  return data ?? [];
}

export async function moveCandidates(ids: string[], categoryId: number | null): Promise<string | null> {
  const { sb } = await open();
  const { error } = await sb.from("autokit_tistory_candidates").update({ category_id: categoryId }).in("id", ids.slice(0, 500));
  return error ? "카테고리를 바꾸지 못했습니다." : null;
}

/** AI 글쓰기 화면이 글감 출처(v1.87)를 만들 때 읽는 후보 1건. */
export async function getCandidateSource(id: string) {
  const { sb } = await open();
  const { data } = await sb.from("autokit_tistory_candidates").select("id, user_id, source_type, source_input, created_at").eq("id", id).maybeSingle();
  return data;
}

const PER_PAGE = 9;
export async function listPosts(page: number, categorySlug: string | null, query: string) {
  const { sb } = await open();
  const from = (Math.max(1, Math.floor(page) || 1) - 1) * PER_PAGE;
  const cats = "autokit_tistory_post_categories(autokit_tistory_categories(id, name, slug))";
  // 카테고리로 거를 때도 글에 붙은 카테고리는 모두 보여 준다
  let q = categorySlug
    ? sb.from("autokit_tistory_posts").select(`id, title, excerpt, published_at, reading_minutes, created_at, ${cats}, hit:autokit_tistory_post_categories!inner(autokit_tistory_categories!inner(slug))`, { count: "exact" }).eq("hit.autokit_tistory_categories.slug", categorySlug)
    : sb.from("autokit_tistory_posts").select(`id, title, excerpt, published_at, reading_minutes, created_at, ${cats}`, { count: "exact" });
  if (query.trim()) q = q.ilike("title", `%${query.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&")}%`);
  const { data, count } = await q.order("published_at", { ascending: false }).order("id", { ascending: false }).range(from, from + PER_PAGE - 1);
  const posts = (data ?? []).map(({ autokit_tistory_post_categories: pc, hit: _, ...p }: any) => ({ ...p, categories: pc.map((x: any) => x.autokit_tistory_categories).filter(Boolean) }));
  return { posts, total: count ?? 0 };
}

export async function loadDashboard() {
  const { sb } = await open();
  const [posts, candidates, categories] = await Promise.all([
    sb.from("autokit_tistory_posts").select("id, title, published_at, created_at", { count: "exact" }).order("created_at", { ascending: false }).limit(5),
    sb.from("autokit_tistory_candidates").select("id, title, keywords", { count: "exact" }).order("created_at", { ascending: false }).limit(3),
    sb.from("autokit_tistory_categories").select("id", { count: "exact", head: true }),
  ]);
  return { posts: posts.data ?? [], postCount: posts.count ?? 0, candidates: candidates.data ?? [], candidateCount: candidates.count ?? 0, categoryCount: categories.count ?? 0 };
}

/* ---- 카테고리 관리 모달(원본은 화면이 DB를 바로 고쳤다) — 실패하면 원본처럼 오류 문장을 돌려준다 ---- */

export async function listCategoriesForManage() {
  const { sb } = await open();
  const { data, error } = await sb.from("autokit_tistory_categories").select("id, name, slug, sort_order").order("sort_order").order("id");
  return { data: data ?? [], error: error?.message ?? null };
}

export async function addCategory(name: string, slug: string, sortOrder: number): Promise<string | null> {
  const { sb } = await open();
  const { error } = await sb.from("autokit_tistory_categories").insert([{ name: name.trim().slice(0, 100), slug: slug.slice(0, 120), sort_order: Math.floor(sortOrder) || 0 }]);
  return error?.message ?? null;
}

export async function renameCategory(id: number, name: string): Promise<string | null> {
  const { sb } = await open();
  const { error } = await sb.from("autokit_tistory_categories").update({ name: name.trim().slice(0, 100) }).eq("id", id);
  return error?.message ?? null;
}

export async function deleteCategory(id: number): Promise<string | null> {
  const { sb } = await open();
  // 카테고리 릴레이션 삭제 후 본체 삭제(원본 순서)
  await sb.from("autokit_tistory_post_categories").delete().eq("category_id", id);
  const { error } = await sb.from("autokit_tistory_categories").delete().eq("id", id);
  return error?.message ?? null;
}

/** 바로 위/아래 카테고리와 sort_order 를 맞바꾼다. */
export async function swapCategoryOrder(a: { id: number; sort_order: number }, b: { id: number; sort_order: number }): Promise<string | null> {
  const { sb } = await open();
  const [{ error: err1 }, { error: err2 }] = await Promise.all([
    sb.from("autokit_tistory_categories").update({ sort_order: b.sort_order }).eq("id", a.id),
    sb.from("autokit_tistory_categories").update({ sort_order: a.sort_order }).eq("id", b.id),
  ]);
  return err1?.message || err2?.message || null;
}
