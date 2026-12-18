import { Suspense } from "react";
import { Fresh } from "@/features/autokit/shared/fresh";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { getThreadsAccountForUser } from "@/features/autokit/threads/lib/threads/memberAccount";
import { createClient } from "@/features/autokit/shared/supabase";
import { PostForm } from "@/features/autokit/threads/components/posts/PostForm";
import { createPostAction } from "@/features/autokit/threads/lib/actions/posts";

interface NewPostPageProps {
  searchParams: Promise<{ topic?: string; keywords?: string; candidateId?: string; content?: string }>;
}

export default function NewPostPage(props: NewPostPageProps) {
  return <Suspense fallback={<p role="status">새 게시글을 준비하는 중…</p>}><NewPostForm {...props} /></Suspense>;
}

async function NewPostForm({ searchParams }: NewPostPageProps) {
  const user = await requireProgramAccess();
  const supabase = await createClient();
  const sp = await searchParams;

  let loadedContent = sp.content ?? "";

  // candidateId나 topic이 제공된 경우 Supabase threads_candidates 테이블에서 기존 생성 콘텐츠 조회
  if (!loadedContent && (sp.candidateId || sp.topic)) {
    let query = supabase.from("autokit_threads_candidates").select("content, keywords").eq("user_id", user.id);
    if (sp.candidateId) {
      query = query.eq("id", sp.candidateId);
    } else if (sp.topic) {
      query = query.eq("title", sp.topic);
    }
    const { data: cand } = await query.order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (cand?.content) {
      loadedContent = cand.content;
    }
  }

  // v1.21: 공용 연결 계정 포함
  const account = await getThreadsAccountForUser(user.id);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-6 text-2xl font-semibold text-neutral-900">새 게시글 작성</h1>
      <Fresh key={JSON.stringify(sp)}>
      <PostForm
        action={createPostAction}
        submitLabel="게시물 생성하기"
        hasThreadsAccount={Boolean(account)}
        aiGenerateOnSubmit
        initialTopic={sp.topic ?? ""}
        initialKeywords={sp.keywords ? sp.keywords.split(",").map((k) => k.trim()).filter(Boolean) : []}
        initialContent={loadedContent}
      />
      </Fresh>
    </div>
  );
}
