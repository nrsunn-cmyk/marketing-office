import { extensionRpc, extensionToken, unauthorized } from "@/features/autokit/tistory/extension-api";
import { publicationOf } from "@/features/autokit/tistory/utils/autoPublication";
import { htmlToInputBlocks } from "@/features/autokit/tistory/utils/extensionContent";
import { LEASE_MS } from "@/features/autokit/tistory/utils/extensionTask";
import { privateJson } from "@/features/autokit/tistory/utils/privateResponse";
import { readTistoryPublish } from "@/features/autokit/tistory/utils/tistoryPublish";

type Claimed = { id: number; runId: string; title: string | null; content: string | null; handoffAt: string; publish: unknown };

// 확장 작업기가 10초마다 부르는 "자동 입력 작업 가져가기"(원본 v1.40).
// 웹에서 방금 보낸(30분 이내) 본인 글 중 가장 오래된 1건을 "입력 중"으로 바꾸면서 가져간다(DB 함수 하나로, 두 확장이 같은 글을 가져가지 않는다).
// 자동 발행을 모르는 옛 확장에는 자동 발행 원고를 주지 않는다.
export async function POST(request: Request) {
  const token = extensionToken(request);
  if (!token) return unauthorized();
  const capabilities = await request.json().catch(() => ({}));
  try {
    const claim = await extensionRpc<{ post: Claimed | null }>("claim", token, { p_supports_auto: capabilities?.supportsAutoPublish === true });
    if (!claim) return unauthorized();
    if (!claim.post) return privateJson({ task: null });
    const { id, runId, title, content, handoffAt, publish } = claim.post;
    const { blocks, tags } = htmlToInputBlocks(content || "", title || "");
    return privateJson({
      task: {
        id,
        runId,
        leaseSeconds: LEASE_MS / 1000,
        title: title || "",
        handoffAt,
        blocks,
        tags,
        automatic: publicationOf(publish)?.state === "queued",
        publish: readTistoryPublish(publish), // 회원이 정한 카테고리·공개 범위·댓글·홈주제·발행 시점(없으면 기본값)
      },
    });
  } catch {
    return privateJson({ error: "자동 입력 작업 확인 중 서버 오류가 발생했습니다." }, { status: 503 });
  }
}
