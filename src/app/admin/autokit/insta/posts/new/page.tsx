import { Fresh } from "@/features/autokit/shared/fresh";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { getRegisteredApiKeys, type ApiKeyProvider } from "@/features/autokit/shared/api-keys";
import { createClient } from "@/features/autokit/shared/supabase";
import { PostForm } from "@/features/autokit/insta/components/posts/PostForm";
import { createPostAction } from "@/features/autokit/insta/lib/actions/posts";
import { getInstaAccountForUser } from "@/features/autokit/insta/lib/instagram/memberAccount";

interface NewPostPageProps {
  searchParams: Promise<{ topic?: string; keywords?: string; candidateId?: string; caption?: string; hashtags?: string; postType?: string }>;
}

const list = (v?: string) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);

export default async function NewPostPage({ searchParams }: NewPostPageProps) {
  const user = await requireProgramAccess();
  const sp = await searchParams;
  let caption = sp.caption ?? "";
  let hashtags = list(sp.hashtags);
  let keywords = list(sp.keywords);

  // 후보 목록은 글이 길어 candidateId 만 넘긴다
  if (!caption && sp.candidateId) {
    const { data } = await (await createClient()).from("autokit_insta_candidates").select("caption, hashtags, keywords").eq("user_id", user.id).eq("id", sp.candidateId).maybeSingle();
    if (data) ({ caption, hashtags, keywords } = data as { caption: string; hashtags: string[]; keywords: string[] });
  }
  const [account, keys] = await Promise.all([getInstaAccountForUser(user.id), getRegisteredApiKeys(user.id)]);

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-6 text-2xl font-semibold text-slate-100">새 게시글 작성</h1>
      <Fresh key={JSON.stringify(sp)}>
        <PostForm
          action={createPostAction}
          submitLabel="게시물 생성하기"
          mode="create"
          hasInstagramAccount={Boolean(account)}
          registeredProviders={(Object.keys(keys) as ApiKeyProvider[]).filter((p) => keys[p].registered)}
          initialPostType={sp.postType === "card_news" ? "card_news" : "feed"}
          initialTopic={sp.topic ?? ""}
          initialKeywords={keywords}
          initialCaption={caption}
          initialHashtags={hashtags}
        />
      </Fresh>
    </div>
  );
}
