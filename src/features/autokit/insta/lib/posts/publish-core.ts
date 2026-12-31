import "server-only";
import { createClient } from "@/features/autokit/shared/supabase";
import { graphBaseFor, publishInstagramCarousel, publishInstagramPost } from "@/features/autokit/insta/lib/instagram/client";
import { getInstaAccountForUser, type InstaAccount } from "@/features/autokit/insta/lib/instagram/memberAccount";

/** 캡션 본문 + 해시태그 블록을 합쳐 실제 인스타그램에 보낼 글을 만든다. */
export function buildInstagramCaption(caption: string, hashtags: string[]): string {
  const tags = hashtags.filter((h) => h.trim().length > 0);
  return tags.length === 0 ? caption : `${caption}\n\n${tags.map((h) => `#${h.replace(/^#/, "")}`).join(" ")}`;
}

/** 이미지 1장이면 피드, 2장 이상이면 카드뉴스(캐러셀)로 올린다. */
export async function publishToInstagram(post: { caption: string; hashtags: string[]; image_urls: string[] }, account: InstaAccount) {
  const [imageUrl, ...more] = post.image_urls;
  if (!imageUrl) throw new Error("게시할 이미지가 없습니다. 슬라이드 이미지를 먼저 생성해주세요.");
  const base = { graphBase: graphBaseFor(account.auth_method), accessToken: account.access_token, igUserId: account.ig_user_id, caption: buildInstagramCaption(post.caption, post.hashtags) };
  return more.length === 0 ? publishInstagramPost({ ...base, imageUrl }) : publishInstagramCarousel({ ...base, imageUrls: post.image_urls });
}

/** 지금 게시(화면 단추). 읽어 둔 상태 그대로일 때만 선점해 올리고(두 번 눌러도 한 번만), 결과는 글 줄에 적는다. */
export async function publishPost(userId: string, postId: string, expected: { status: string; updated_at: string }): Promise<void> {
  const supabase = await createClient();
  const write = (patch: Record<string, unknown>) => supabase.from("autokit_insta_posts").update(patch).eq("id", postId).eq("user_id", userId);
  const { data: post, error } = await write({ status: "publishing", error_message: null })
    .eq("status", expected.status).eq("updated_at", expected.updated_at).select("caption, hashtags").maybeSingle();
  if (error || !post) return;
  try {
    const account = await getInstaAccountForUser(userId);
    if (!account) throw new Error("먼저 인스타그램 계정을 연결해주세요.");
    const { data: slides, error: slidesError } = await supabase.from("autokit_insta_post_slides").select("image_url").eq("post_id", postId).order("slide_order");
    if (slidesError) throw new Error("슬라이드를 불러오지 못했습니다.");
    const image_urls = slides.map((s) => s.image_url as string | null).filter((u): u is string => !!u);
    const { mediaId, permalink } = await publishToInstagram({ caption: post.caption, hashtags: post.hashtags ?? [], image_urls }, account);
    await write({ status: "published", ig_media_id: mediaId, ig_permalink: permalink, published_at: new Date().toISOString() });
  } catch (e) {
    await write({ status: "failed", error_message: e instanceof Error ? e.message : "게시에 실패했습니다." });
  }
}
