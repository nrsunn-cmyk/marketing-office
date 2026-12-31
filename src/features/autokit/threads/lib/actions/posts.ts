"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { ensureSchedulerRunning, scheduleBlockReason } from "@/features/autokit/shared/scheduler";
import { isPublishStuck, POST_CHANGED } from "@/features/autokit/shared/publishStatus";
import { createClient } from "@/features/autokit/shared/supabase";
import { publishClaimedPost, publishPost } from "@/features/autokit/threads/lib/posts/publish-core";
import { postFormSchema } from "@/features/autokit/threads/lib/validation";

const BASE = "/admin/autokit/threads";
const TABLE = "autokit_threads_posts";

export interface PostActionState {
  error?: string;
}

function parsePostForm(formData: FormData) {
  return postFormSchema.safeParse({
    content: formData.get("content"),
    imageUrl: formData.get("imageUrl") ?? "",
    videoFileName: formData.get("videoFileName") ?? "",
    publishMode: formData.get("publishMode"),
    scheduledAt: formData.get("scheduledAt") ?? "",
  });
}

/** 새 글(postId 없음)·수정 공통: 저장 → 예약이면 실행 작업 켜기 → 즉시 게시면 게시 */
async function savePost(postId: string | null, formData: FormData): Promise<PostActionState> {
  const user = await requireProgramAccess();
  const parsed = parsePostForm(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "입력값을 확인해주세요." };
  const { content, imageUrl, videoFileName, publishMode, scheduledAt } = parsed.data;
  const supabase = await createClient();

  let seen: { status: string; updated_at: string } | null = null;
  if (postId) {
    const { data: existing } = await supabase.from(TABLE).select("status, updated_at").eq("id", postId).eq("user_id", user.id).maybeSingle();
    if (!existing || existing.status === "published" || (existing.status === "publishing" && !isPublishStuck(existing.status, existing.updated_at))) return { error: "게시 완료되었거나 게시 중인 글은 수정할 수 없습니다." };
    seen = existing;
  }
  const scheduling = publishMode === "schedule";
  if (scheduling) {
    const blocked = await scheduleBlockReason(user.id);
    if (blocked) return { error: blocked };
  }

  const values = {
    content,
    image_url: imageUrl || null,
    video_filename: videoFileName || null,
    status: scheduling ? "scheduled" : "draft",
    scheduled_at: scheduling ? scheduledAt : null,
  };
  const q = seen
    ? supabase.from(TABLE).update(values).eq("id", postId).eq("user_id", user.id).eq("status", seen.status).eq("updated_at", seen.updated_at)
    : supabase.from(TABLE).insert({ ...values, user_id: user.id });
  const { data: saved, error } = await q.select("id, status, updated_at").maybeSingle();
  if (error?.message === "threads_image_unavailable") return { error: "이미지가 삭제 중이거나 사용할 수 없습니다. 해당 이미지를 빼고 다시 저장해 주세요." };
  if (!error && !saved && seen) return { error: POST_CHANGED };
  if (error || !saved) return { error: "게시글 저장에 실패했습니다." };
  const id = saved.id as string;

  if (scheduling) {
    try {
      await ensureSchedulerRunning("threads", user.id);
    } catch (e) {
      await supabase.from(TABLE).update({ status: "draft", scheduled_at: null }).eq("id", id).eq("user_id", user.id).eq("status", "scheduled");
      return { error: `예약 실행 작업을 켜지 못해 예약을 취소하고 임시저장했습니다(게시글 관리에 있습니다). ${e instanceof Error ? e.message : ""}`.trim() };
    }
  }
  if (publishMode === "now") await publishPost(user.id, id, saved);

  revalidatePath(`${BASE}/posts`);
  redirect(`${BASE}/posts/${id}`);
}

export async function createPostAction(_prev: PostActionState, formData: FormData): Promise<PostActionState> {
  return savePost(null, formData);
}

export async function updatePostAction(postId: string, _prev: PostActionState, formData: FormData): Promise<PostActionState> {
  return savePost(postId, formData);
}

export async function deletePostAction(formData: FormData) {
  const user = await requireProgramAccess();
  await (await createClient()).from(TABLE).delete().eq("id", String(formData.get("postId"))).eq("user_id", user.id);
  revalidatePath(`${BASE}/posts`);
  redirect(`${BASE}/posts`);
}

export async function publishNowAction(formData: FormData) {
  const user = await requireProgramAccess();
  const { data: post } = await (await createClient()).from(TABLE).select("id, content, image_url, status, updated_at").eq("id", String(formData.get("postId"))).eq("user_id", user.id).maybeSingle();
  if (!post) redirect(`${BASE}/posts`);
  // 다시 제출돼도 이미 올렸거나 올리는 중이면 또 올리지 않는다
  if (post.status !== "published" && (post.status !== "publishing" || isPublishStuck(post.status, post.updated_at))) await publishPost(user.id, post.id, post);
  revalidatePath(`${BASE}/posts`);
  redirect(`${BASE}/posts/${post.id}`);
}

/** 대시보드 「예약 게시 실행」: 시각이 된 내 예약 글을 지금 올린다. */
export async function dispatchScheduledPostsAction() {
  const user = await requireProgramAccess();
  const supabase = await createClient();
  const { data: due } = await supabase.from(TABLE).select("id").eq("user_id", user.id).eq("status", "scheduled").lte("scheduled_at", new Date().toISOString());
  for (const { id } of due ?? []) {
    // 자동 실행과 겹쳐도 먼저 가져간 쪽만 올린다
    const { data: post } = await supabase.from(TABLE).update({ status: "publishing" }).eq("id", id).eq("status", "scheduled").select("content, image_url").maybeSingle();
    if (post) await publishClaimedPost(user.id, id, post);
  }
  revalidatePath(`${BASE}/posts`);
  redirect(`${BASE}/posts`);
}
