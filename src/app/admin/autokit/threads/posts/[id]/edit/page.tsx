import { notFound, redirect } from "next/navigation";
import { Fresh } from "@/features/autokit/shared/fresh";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { getThreadsAccountForUser } from "@/features/autokit/threads/lib/threads/memberAccount";
import { createClient } from "@/features/autokit/shared/supabase";
import { PostForm } from "@/features/autokit/threads/components/posts/PostForm";
import { updatePostAction } from "@/features/autokit/threads/lib/actions/posts";
import { toDatetimeLocalValue } from "@/features/autokit/threads/lib/date";

export default async function PostEditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireProgramAccess();
  const supabase = await createClient();

  const [{ data: post }, account] = await Promise.all([
    supabase.from("autokit_threads_posts").select("*").eq("id", id).eq("user_id", user.id).maybeSingle(),
    getThreadsAccountForUser(user.id),
  ]);

  if (!post) notFound();

  const isEditable = post.status === "draft" || post.status === "scheduled" || post.status === "failed";
  if (!isEditable) redirect(`/admin/autokit/threads/posts/${id}`);

  const boundUpdateAction = updatePostAction.bind(null, post.id);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-6 text-2xl font-semibold text-neutral-900">게시글 수정</h1>
      <Fresh>
      <PostForm
        action={boundUpdateAction}
        submitLabel="저장하기"
        initialContent={post.content}
        initialImageUrl={post.image_url ?? ""}
        initialVideoFileName={post.video_filename ?? ""}
        initialScheduledAtLocal={toDatetimeLocalValue(post.scheduled_at)}
        initialPublishMode={post.status === "scheduled" ? "schedule" : "draft"}
        hasThreadsAccount={Boolean(account)}
      />
      </Fresh>
    </div>
  );
}
