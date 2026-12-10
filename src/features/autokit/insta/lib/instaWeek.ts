import "server-only";
import { createClient } from "@/features/autokit/shared/supabase";
import { bucketByKstDay, previewText, weekStartIso, type DayCount } from "@/features/autokit/insta/lib/weekChart/bucket";
import type { DayReplyItem } from "@/features/autokit/insta/components/weekChart/WeekReplyPanel";

const FEED = { key: "feed", label: "📸 피드", color: "#ec4899" };
export const INSTA_SERIES = [FEED];

const published = async (userId: string, columns: string, from: string) =>
  (await createClient()).from("autokit_insta_posts").select(columns).eq("user_id", userId).eq("status", "published").gte("published_at", from);

/** 대시보드 「최근 7일 게시」: 한국 날짜별 게시 건수 */
export async function loadInstaWeek(userId: string): Promise<DayCount[]> {
  const now = Date.now();
  const { data } = await published(userId, "published_at", weekStartIso(now));
  return bucketByKstDay(((data ?? []) as unknown as { published_at: string }[]).map((r) => ({ at: r.published_at, series: FEED.key })), now);
}

/** 막대를 눌렀을 때 그날 게시한 글(최근 50건) */
export async function loadInstaDay(userId: string, range: { from: string; to: string }): Promise<{ items?: DayReplyItem[]; error?: string }> {
  const { data, error } = await (await createClient())
    .from("autokit_insta_posts")
    .select("id, caption, ig_permalink, cover_image_url, published_at")
    .eq("user_id", userId)
    .eq("status", "published")
    .gte("published_at", range.from)
    .lt("published_at", range.to)
    .order("published_at", { ascending: false })
    .limit(50);
  if (error) return { error: "그날 목록을 불러오지 못했습니다. 잠시 후 다시 눌러 주세요." };
  return { items: data.map((r) => ({ key: r.id, tag: FEED.label, color: FEED.color, at: r.published_at, reply: previewText(r.caption), href: r.ig_permalink, thumbUrl: r.cover_image_url })) };
}
