import "server-only";
import { createClient } from "@/features/autokit/shared/supabase";
import { publishThreadsPost } from "@/features/autokit/threads/lib/threads/client";
import { getThreadsAccountForUser, type ThreadsAccountForUser } from "@/features/autokit/threads/lib/threads/memberAccount";

type PostBody = { content: string; image_url: string | null };

export function publishToThreads(post: PostBody, account: ThreadsAccountForUser) {
  const images = (post.image_url ?? "").split(",").map((u) => u.trim()).filter(Boolean);
  return publishThreadsPost({
    accessToken: account.access_token,
    threadsUserId: account.threads_user_id,
    text: post.content,
    imageUrl: images.length === 1 ? images[0] : null,
    imageUrls: images.length > 1 ? images : undefined,
  });
}

/** 지금 게시(화면 단추). 결과는 글 줄에 적는다. */
export async function publishPost(userId: string, postId: string, post: PostBody): Promise<void> {
  const write = async (patch: Record<string, unknown>) =>
    (await createClient()).from("autokit_threads_posts").update(patch).eq("id", postId).eq("user_id", userId);
  await write({ status: "publishing", error_message: null });
  try {
    const account = await getThreadsAccountForUser(userId);
    if (!account) throw new Error("먼저 Threads 계정을 연결해주세요.");
    const { threadsPostId, permalink } = await publishToThreads(post, account);
    await write({ status: "published", threads_post_id: threadsPostId, threads_permalink: permalink ?? null });
  } catch (e) {
    await write({ status: "failed", error_message: e instanceof Error ? e.message : "게시에 실패했습니다." });
  }
}
