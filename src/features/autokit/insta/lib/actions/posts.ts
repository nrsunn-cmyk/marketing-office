"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { ensureSchedulerRunning, scheduleBlockReason } from "@/features/autokit/shared/scheduler";
import { createClient } from "@/features/autokit/shared/supabase";
import { publishPost } from "@/features/autokit/insta/lib/posts/publish-core";
import { isPublishStuck, POST_CHANGED } from "@/features/autokit/shared/publishStatus";
import { postFormSchema } from "@/features/autokit/insta/lib/validation";

const BASE = "/admin/autokit/insta";
const TABLE = "autokit_insta_posts";

export interface PostActionState {
  error?: string;
}

interface SlideInput {
  imagePrompt: string;
  imageUrl: string;
  sourceParagraph?: string;
}

function parseHashtags(raw: FormDataEntryValue | null): string[] {
  return String(raw ?? "")
    .split(/[,\s#]+/)
    .map((h) => h.trim())
    .filter(Boolean);
}

function parseSlides(raw: FormDataEntryValue | null): SlideInput[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(String(raw));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is SlideInput => typeof s?.imageUrl === "string" && s.imageUrl.trim().length > 0,
    );
  } catch {
    return [];
  }
}

function parsePostForm(formData: FormData) {
  return postFormSchema.safeParse({
    postType: formData.get("postType"),
    caption: formData.get("caption"),
    hashtags: formData.get("hashtags") ?? "",
    slidesJson: formData.get("slidesJson") ?? "",
    publishMode: formData.get("publishMode"),
    scheduledAt: formData.get("scheduledAt") ?? "",
  });
}

/** 새 글(postId 없음)·수정 공통. 수정 화면의 슬라이드는 slides.ts 액션이 따로 저장하므로 여기서 건드리지 않는다. */
async function savePost(postId: string | null, formData: FormData): Promise<PostActionState> {
  const user = await requireProgramAccess();
  const parsed = parsePostForm(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "입력값을 확인해주세요." };
  const { postType, caption, publishMode, scheduledAt } = parsed.data;
  const slides = postId ? [] : parseSlides(formData.get("slidesJson"));
  if (!postId && slides.length === 0) return { error: "이미지를 먼저 생성해주세요. 인스타그램 게시물은 이미지가 필수입니다." };
  const supabase = await createClient();

  let seen: { status: string; updated_at: string } | null = null;
  if (postId) {
    const { data: existing } = await supabase.from(TABLE).select("status, updated_at").eq("id", postId).eq("user_id", user.id).maybeSingle();
    if (!existing || existing.status === "published" || existing.status === "publishing") return { error: "게시 완료되었거나 게시 중인 글은 수정할 수 없습니다." };
    seen = existing;
  }
  const scheduling = publishMode === "schedule";
  if (scheduling) {
    const blocked = await scheduleBlockReason(user.id);
    if (blocked) return { error: blocked };
  }

  // 슬라이드까지 저장한 뒤에 예약 상태로 바꾼다(이미지 없이 발행이 시작되지 않게)
  const values = { caption, hashtags: parseHashtags(formData.get("hashtags")), status: "draft", scheduled_at: null };
  const q = seen
    ? supabase.from(TABLE).update(values).eq("id", postId).eq("user_id", user.id).eq("status", seen.status).eq("updated_at", seen.updated_at)
    : supabase.from(TABLE).insert({ ...values, user_id: user.id, post_type: postType, cover_image_url: slides[0].imageUrl });
  const { data: saved, error } = await q.select("id, status, updated_at").maybeSingle();
  if (!error && !saved && seen) return { error: POST_CHANGED };
  if (error || !saved) return { error: "게시글 저장에 실패했습니다." };
  const id = saved.id as string;

  if (slides.length > 0) {
    const { error: slideError } = await supabase.from("autokit_insta_post_slides").insert(
      slides.map((s, i) => ({ post_id: id, user_id: user.id, slide_order: i + 1, source_paragraph: s.sourceParagraph ?? null, image_prompt: s.imagePrompt, image_url: s.imageUrl, image_urls: [s.imageUrl] })),
    );
    if (slideError) {
      await supabase.from(TABLE).delete().eq("id", id).eq("user_id", user.id);
      return { error: "슬라이드 저장에 실패했습니다." };
    }
  }
  if (scheduling) {
    const set = (patch: Record<string, unknown>) => supabase.from(TABLE).update(patch).eq("id", id).eq("user_id", user.id);
    const { data: scheduled, error: scheduleError } = await set({ status: "scheduled", scheduled_at: scheduledAt })
      .eq("status", saved.status).eq("updated_at", saved.updated_at).select("id").maybeSingle();
    if (scheduleError) return { error: "예약에 실패해 임시저장했습니다(게시글 관리에 있습니다)." };
    if (!scheduled) return { error: POST_CHANGED };
    try {
      await ensureSchedulerRunning("insta", user.id);
    } catch (e) {
      await set({ status: "draft", scheduled_at: null }).eq("status", "scheduled");
      return { error: `예약 실행 작업을 켜지 못해 예약을 취소하고 임시저장했습니다(게시글 관리에 있습니다). ${e instanceof Error ? e.message : ""}`.trim() };
    }
  }
  if (publishMode === "now") await publishPost(user.id, id, { status: saved.status, updated_at: saved.updated_at });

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
  const { data: post } = await (await createClient()).from(TABLE).select("id, status, updated_at").eq("id", String(formData.get("postId"))).eq("user_id", user.id).maybeSingle();
  if (!post) redirect(`${BASE}/posts`);
  // 다시 제출돼도 이미 올렸거나 올리는 중이면 또 올리지 않는다
  if (post.status !== "published" && (post.status !== "publishing" || isPublishStuck(post.status, post.updated_at))) await publishPost(user.id, post.id, post);
  revalidatePath(`${BASE}/posts`);
  redirect(`${BASE}/posts/${post.id}`);
}

/** 대시보드 「예약 게시 즉시 실행」: 시각이 된 내 예약 글을 지금 올린다. */
export async function dispatchScheduledPostsAction() {
  const user = await requireProgramAccess();
  const supabase = await createClient();
  const { data: due } = await supabase.from(TABLE).select("id").eq("user_id", user.id).eq("status", "scheduled").lte("scheduled_at", new Date().toISOString());
  for (const { id } of due ?? []) {
    // 자동 실행과 겹쳐도 먼저 가져간 쪽만 올린다
    const { data: got } = await supabase.from(TABLE).update({ status: "publishing" }).eq("id", id).eq("status", "scheduled").select("status, updated_at").maybeSingle();
    if (got) await publishPost(user.id, id, got);
  }
  revalidatePath(`${BASE}/posts`);
  redirect(`${BASE}/posts`);
}
