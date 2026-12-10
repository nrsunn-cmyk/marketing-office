export type PostStatus = "draft" | "scheduled" | "publishing" | "published" | "failed";
export type ThreadsSourceType = "http" | "rss" | "perplexity";

export interface ThreadsCandidate {
  id: string;
  source_type: ThreadsSourceType;
  source_input: string;
  title: string;
  content: string;
  keywords: string[];
  status: "collected" | "used";
  category_id: string | null;
  created_at: string;
}
export interface ThreadsCategory {
  id: string;
  name: string;
  color: string | null;
  sort_order: number;
}

export const POST_STATUS_LABELS: Record<PostStatus, string> = {
  draft: "임시저장",
  scheduled: "예약됨",
  publishing: "게시 중",
  published: "게시 완료",
  failed: "게시 실패",
};
