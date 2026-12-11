import { notFound, redirect } from "next/navigation";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { createClient } from "@/features/autokit/shared/supabase";
import { getInstaAccountForUser } from "@/features/autokit/insta/lib/instagram/memberAccount";
import { PostForm } from "@/features/autokit/insta/components/posts/PostForm";
import { SlideGallery } from "@/features/autokit/insta/components/posts/SlideGallery";
import { updatePostAction } from "@/features/autokit/insta/lib/actions/posts";
import { toDatetimeLocalValue } from "@/features/autokit/insta/lib/date";

// "즉시 게시" 선택 시 이 페이지의 서버 액션(updatePostAction)이 publishPost()까지 호출한다.
// posts/new/page.tsx와 동일한 이유로 넉넉하게 늘린다.
export const maxDuration = 120;

export default async function PostEditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireProgramAccess();
  const supabase = await createClient();

  const [{ data: post }, { data: account }, { data: slides }] = await Promise.all([
    supabase.from("autokit_insta_posts").select("*").eq("id", id).eq("user_id", user.id).maybeSingle(),
    getInstaAccountForUser(user.id).then((data) => ({ data })),
    supabase
      .from("autokit_insta_post_slides")
      .select("*")
      .eq("post_id", id)
      .eq("user_id", user.id)
      .order("slide_order", { ascending: true }),
  ]);

  if (!post) notFound();

  const isEditable = post.status === "draft" || post.status === "scheduled" || post.status === "failed";
  if (!isEditable) redirect(`/admin/autokit/insta/posts/${id}`);

  const boundUpdateAction = updatePostAction.bind(null, post.id);

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-6 text-2xl font-semibold text-slate-100">게시글 수정</h1>

      <div className="mb-8">
        <h2 className="mb-3 text-sm font-medium text-slate-200">
          {post.post_type === "card_news" ? "카드뉴스 슬라이드" : "이미지"}
        </h2>
        <SlideGallery postId={post.id} slides={slides ?? []} />
      </div>

      <PostForm
        action={boundUpdateAction}
        submitLabel="저장하기"
        mode="edit"
        initialPostType={post.post_type}
        initialCaption={post.caption}
        initialHashtags={post.hashtags ?? []}
        initialScheduledAtLocal={toDatetimeLocalValue(post.scheduled_at)}
        initialPublishMode={post.status === "scheduled" ? "schedule" : "draft"}
        hasInstagramAccount={Boolean(account)}
      />
    </div>
  );
}
