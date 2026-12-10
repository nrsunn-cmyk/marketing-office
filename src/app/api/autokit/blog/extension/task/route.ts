import { extensionRpc, extensionToken, unauthorized } from "@/features/autokit/blog/extension-api";
import { htmlToInputBlocks } from "@/features/autokit/blog/utils/extensionContent";
import { readNaverCategory } from "@/features/autokit/blog/utils/naverCategory";
import { privateJson } from "@/features/autokit/blog/utils/privateResponse";

/** 크롬 확장이 10초마다 부르는 「보낸 글 가져가기」 */
export async function POST(request: Request) {
  const token = extensionToken(request);
  if (!token) return unauthorized();
  try {
    const claim = await extensionRpc<{ post: { id: number; runId: string; title: string; content: string | null; handoffAt: string; category: unknown } | null }>("claim", token);
    if (!claim) return unauthorized();
    if (!claim.post) return privateJson({ task: null });
    const { content, category, ...post } = claim.post;
    return privateJson({ task: { ...post, leaseSeconds: 180, ...htmlToInputBlocks(content ?? "", post.title), category: readNaverCategory(category) } });
  } catch {
    return privateJson({ error: "자동 입력 작업을 확인하지 못했습니다." }, { status: 503 });
  }
}
