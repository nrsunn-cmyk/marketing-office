"use server";

// AUTOKIT-CARDNEWS-02: 카드뉴스 「인스타그램에 올리기」·게시 기록·최근 7일 게시·예약 상태.
// 원본 /api/cardnews/instagram/{,upload,publish,posts}·/api/cardnews/scheduler 대신 앱 인스타 글(autokit_insta_posts, post_type card_news)·
// 슬라이드(autokit_insta_post_slides)·기존 즉시 게시(publishPost)·예약 발행(cron-job.org, /api/autokit/insta/dispatch)을 그대로 쓴다.
import { revalidatePath } from "next/cache";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { createClient } from "@/features/autokit/shared/supabase";
import { ensureSchedulerRunning, scheduleBlockReason, schedulerState, type SchedulerState } from "@/features/autokit/shared/scheduler";
import { publishPost } from "@/features/autokit/insta/lib/posts/publish-core";
import { POST_CHANGED } from "@/features/autokit/shared/publishStatus";
import { loadInstaDay, loadInstaWeek } from "@/features/autokit/insta/lib/instaWeek";
import { weekDayRange, type DayCount } from "@/features/autokit/insta/lib/weekChart/bucket";
import type { DayReplyResult } from "@/features/autokit/insta/components/weekChart/WeekReplyPanel";
import { buildCardnewsPostRequest } from "./instaPost";

const TABLE = "autokit_insta_posts";
const CONNECT_URL = "/admin/autokit/insta/settings";
const UUID = /^[0-9a-f-]{36}$/i;

export type InstaStatus = { connected: boolean; username: string; expired: boolean; connectUrl: string };
export type CardnewsPostStatus = "draft" | "scheduled" | "publishing" | "published" | "failed";
export type CardnewsPostRow = {
  id: string;
  caption: string;
  page_count: number;
  status: CardnewsPostStatus;
  scheduled_at: string | null;
  published_at: string | null;
  permalink: string | null;
  error_message: string | null;
  created_at: string;
};

/** 공용 인스타 연동(1줄) 상태 — 토큰은 풀지 않는다 */
export async function getCardnewsInstaStatusAction(): Promise<InstaStatus> {
  await requireProgramAccess();
  const { data } = await (await createClient()).from("autokit_insta_accounts").select("ig_username, token_expires_at").maybeSingle();
  const expires = data?.token_expires_at ? Date.parse(data.token_expires_at as string) : NaN;
  return { connected: !!data, username: (data?.ig_username as string | null) ?? "", expired: Number.isFinite(expires) && expires <= Date.now(), connectUrl: CONNECT_URL };
}

/**
 * 지금 게시·예약. 이미지는 화면이 카드를 JPEG로 그려 인스타 글 이미지 자리에 먼저 올린 공개 주소.
 * 피드 글 저장(insta/lib/actions/posts.ts savePost)과 같은 순서: 글(임시) → 슬라이드 → 예약 상태/즉시 게시.
 */
export async function createCardnewsPostAction(input: { imageUrls: string[]; caption: string; scheduledAt: string | null; projectId?: string | null }): Promise<
  { error: string } | { status: CardnewsPostStatus; permalink: string | null; scheduledAt: string | null; username: string }
> {
  const user = await requireProgramAccess();
  const origin = (() => {
    try {
      return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
    } catch {
      return "";
    }
  })();
  const req = buildCardnewsPostRequest(input, user.id, origin);
  if (!req.ok) return { error: req.error };
  const { imageUrls, caption, scheduledAt } = req.value;
  if (scheduledAt) {
    const blocked = await scheduleBlockReason(user.id);
    if (blocked) return { error: blocked };
  }
  const status = await getCardnewsInstaStatusAction();
  if (!status.connected || status.expired) return { error: "먼저 「API키등록·플랫폼연동」에서 인스타그램 계정을 연결해 주세요." };

  const supabase = await createClient();
  // 원본 ownProjectId: 본인 프로젝트일 때만 잇고, 아니면 연결 없이 올린다(DB 외래키도 본인 것만 허용)
  const pid = typeof input.projectId === "string" && UUID.test(input.projectId) ? input.projectId : null;
  const { data: own } = pid ? await supabase.from("autokit_cardnews_projects").select("id").eq("id", pid).eq("user_id", user.id).maybeSingle() : { data: null };
  const { data: saved, error } = await supabase
    .from(TABLE)
    .insert({ user_id: user.id, post_type: "card_news", caption, hashtags: [], cover_image_url: imageUrls[0], status: "draft", scheduled_at: null, cardnews_project_id: own ? pid : null })
    .select("id, status, updated_at")
    .single();
  if (error || !saved) return { error: "게시글 저장에 실패했습니다." };
  const id = saved.id as string;
  const { error: slideError } = await supabase
    .from("autokit_insta_post_slides")
    .insert(imageUrls.map((url, i) => ({ post_id: id, user_id: user.id, slide_order: i + 1, image_url: url, image_urls: [url] })));
  if (slideError) {
    await supabase.from(TABLE).delete().eq("id", id).eq("user_id", user.id);
    return { error: "슬라이드 저장에 실패했습니다." };
  }
  revalidatePath("/admin/autokit/insta/posts");

  if (scheduledAt) {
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
    return { status: "scheduled", permalink: null, scheduledAt, username: status.username };
  }

  await publishPost(user.id, id, saved);
  const { data: after } = await supabase.from(TABLE).select("status, ig_permalink, error_message").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (after?.status !== "published") return { error: (after?.error_message as string | null) ?? "게시에 실패했습니다. 게시글 관리에서 다시 게시할 수 있습니다." };
  return { status: "published", permalink: (after.ig_permalink as string | null) ?? null, scheduledAt: null, username: status.username };
}

/** 카드뉴스 예약·게시 기록(최근 30건, 예약을 취소해 임시저장으로 돌아간 글 포함). projectId 를 주면 그 카드뉴스에서 올린 글만 */
export async function listCardnewsPostsAction(projectId?: string): Promise<{ posts?: CardnewsPostRow[]; error?: string }> {
  const user = await requireProgramAccess();
  if (projectId !== undefined && !UUID.test(String(projectId))) return { posts: [] };
  const supabase = await createClient();
  let query = supabase
    .from(TABLE)
    .select("id, caption, status, scheduled_at, published_at, ig_permalink, error_message, created_at")
    .eq("user_id", user.id)
    .eq("post_type", "card_news");
  if (projectId !== undefined) query = query.eq("cardnews_project_id", String(projectId));
  const { data, error } = await query.order("created_at", { ascending: false }).limit(30);
  if (error) return { error: "카드뉴스 게시 기록을 불러오지 못했습니다." };
  const ids = data.map((r) => r.id as string);
  const counts = new Map<string, number>();
  if (ids.length > 0) {
    const { data: slides } = await supabase.from("autokit_insta_post_slides").select("post_id").in("post_id", ids);
    for (const s of slides ?? []) counts.set(s.post_id as string, (counts.get(s.post_id as string) ?? 0) + 1);
  }
  return {
    posts: data.map((r) => ({
      id: r.id as string,
      caption: r.caption as string,
      page_count: counts.get(r.id as string) ?? 0,
      status: r.status as CardnewsPostStatus,
      scheduled_at: r.scheduled_at as string | null,
      published_at: r.published_at as string | null,
      permalink: r.ig_permalink as string | null,
      error_message: r.error_message as string | null,
      created_at: r.created_at as string,
    })),
  };
}

/** 예약 취소: 앱에는 「취소」 상태가 없어 임시저장으로 되돌린다(게시글 관리에서 다시 예약·게시). 이미 올리는 중이면 바꾸지 않는다. */
export async function cancelCardnewsScheduleAction(postId: string): Promise<{ error?: string }> {
  const user = await requireProgramAccess();
  const { data, error } = await (await createClient())
    .from(TABLE)
    .update({ status: "draft", scheduled_at: null })
    .eq("id", String(postId))
    .eq("user_id", user.id)
    .eq("post_type", "card_news")
    .eq("status", "scheduled")
    .select("id")
    .maybeSingle();
  if (error) return { error: "예약을 취소하지 못했습니다." };
  if (!data) return { error: "이미 게시가 시작됐거나 예약이 아닌 글입니다." };
  revalidatePath("/admin/autokit/insta/posts");
  return {};
}

/** 카드뉴스 홈 「📊 최근 7일 게시」(카드뉴스 글만) */
export async function loadCardnewsWeekAction(): Promise<DayCount[]> {
  const user = await requireProgramAccess();
  return loadInstaWeek(user.id, "card_news");
}

export async function loadCardnewsWeekDayAction(dayKey: string): Promise<DayReplyResult> {
  const user = await requireProgramAccess();
  const range = weekDayRange(String(dayKey));
  if (!range) return { items: [] };
  return loadInstaDay(user.id, range, "card_news");
}

/** 예약 발행 상태 줄(피드 글과 같은 하나의 설정) */
export async function loadCardnewsSchedulerStateAction(): Promise<SchedulerState> {
  const user = await requireProgramAccess();
  return schedulerState("insta", user.id);
}
