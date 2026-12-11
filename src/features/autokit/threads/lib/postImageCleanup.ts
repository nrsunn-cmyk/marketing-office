import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 글 이미지 30일 정리(원본 규칙).
 * 1) 게시 완료 30일이 지난 글은 사진 칸에서 우리 저장소 주소를 뺀다(본문·링크는 남김)
 * 2) 그 뒤 어떤 글도 쓰지 않는 30일 지난 파일만 지운다
 */
export const POST_IMAGE_BUCKET = "autokit-post-images";
const RETENTION_MS = 30 * 86_400_000;

/** 공개 주소에서 버킷 안 경로(우리 버킷이 아니면 null) */
export function postImagePath(url: string): string | null {
  const marker = `/${POST_IMAGE_BUCKET}/`;
  const i = url.indexOf(marker);
  return i < 0 ? null : decodeURIComponent(url.slice(i + marker.length).split("?")[0]!);
}

const split = (v: string | null) => (v ?? "").split(",").map((u) => u.trim()).filter(Boolean);

/** 지울 파일: 30일 지남 + 어떤 글도 가리키지 않음 */
export function expiredUnreferenced(files: { path: string; createdAt: string | null }[], imageUrls: (string | null)[], now = Date.now()): string[] {
  const used = new Set(imageUrls.flatMap(split).map(postImagePath));
  return files.filter((f) => f.createdAt && Date.parse(f.createdAt) < now - RETENTION_MS && !used.has(f.path)).map((f) => f.path);
}

export async function cleanupPostImages(sb: SupabaseClient, userId: string): Promise<void> {
  const posts = () => sb.from("autokit_threads_posts").select("id, status, created_at, image_url").eq("user_id", userId).not("image_url", "is", null);
  const { data: before, error } = await posts();
  if (error) throw new Error(error.message);
  for (const p of before) {
    if (p.status !== "published" || Date.parse(p.created_at) >= Date.now() - RETENTION_MS) continue;
    await sb.from("autokit_threads_posts").update({ image_url: split(p.image_url).filter((u) => !postImagePath(u)).join(",") || null }).eq("id", p.id);
  }
  const { data: left, error: e2 } = await posts();
  if (e2) throw new Error(e2.message); // 무엇이 쓰이는지 모르면 지우지 않는다
  const bucket = sb.storage.from(POST_IMAGE_BUCKET);
  // shortcut: 오래된 순 1000개까지만 본다. 더 쌓이면 다음 저장 때 이어서 지운다
  const { data: files } = await bucket.list(userId, { limit: 1000, sortBy: { column: "created_at", order: "asc" } });
  const list = (files ?? []).filter((f) => f.id).map((f) => ({ path: `${userId}/${f.name}`, createdAt: f.created_at ?? null }));
  const gone = expiredUnreferenced(list, left.map((p) => p.image_url));
  if (gone.length) await bucket.remove(gone);
}
