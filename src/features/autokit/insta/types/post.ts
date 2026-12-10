export type PostStatus = "draft" | "scheduled" | "publishing" | "published" | "failed";
export type InstagramAuthMethod = "facebook_login" | "instagram_login";
export type InstaSourceType = "http" | "rss" | "perplexity";
export type InstaPostType = "feed" | "card_news";

export interface InstaSlide {
  id: string;
  slide_order: number;
  image_prompt: string | null;
  image_url: string | null;
  image_urls: string[];
}
export interface InstaCandidate {
  id: string;
  source_type: InstaSourceType;
  source_input: string;
  title: string;
  caption: string;
  hashtags: string[];
  keywords: string[];
  status: "collected" | "used";
  created_at: string;
}

export const POST_STATUS_LABELS: Record<PostStatus, string> = {
  draft: "임시저장",
  scheduled: "예약됨",
  publishing: "게시 중",
  published: "게시 완료",
  failed: "게시 실패",
};
