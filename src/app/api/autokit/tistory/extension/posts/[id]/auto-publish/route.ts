import { extensionRpc, extensionToken, unauthorized } from "@/features/autokit/tistory/extension-api";
import { privateJson } from "@/features/autokit/tistory/utils/privateResponse";
import { publicationOf, publicationFingerprint, tistoryPostUrl } from "@/features/autokit/tistory/utils/autoPublication";

type Row = { id: number; title: string; content: string; tistory_publish: Record<string, unknown> | null; tistory_run_id: string | null; tistory_input_status: string | null };

// 자동 발행(원본 v1.87) 상태 기록: status(읽기) / arm(발행 직전) / published / failed / uncertain.
// 원본과 같은 판단을 하고, 저장은 DB 함수가 「같은 실행·읽은 상태 그대로」일 때만 한다(다른 요청이 먼저 바꿨으면 409).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const token = extensionToken(request);
    if (!token) return unauthorized();
    const id = Number((await context.params).id);
    const input = await request.json().catch(() => null);
    if (!Number.isSafeInteger(id) || id <= 0 || !input || typeof input.runId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.runId)) return privateJson({ error: "글/실행 번호가 필요합니다." }, { status: 400 });
    const found = await extensionRpc<{ post: Row | null }>("post", token, { p_post_id: id });
    if (!found) return unauthorized();
    const row = found.post;
    if (!row) return privateJson({ error: "본인의 보관 기간 안 원고를 찾지 못했습니다." }, { status: 404 });
    const current = publicationOf(row.tistory_publish);
    if (!current || row.tistory_run_id !== input.runId) return privateJson({ error: "현재 자동 포스팅 실행과 다릅니다." }, { status: 409 });
    const response = (publication = current) => privateJson({ publication, title: row.title });
    if (input.action === "status") return response();
    let next = { ...current };
    const now = new Date().toISOString();
    if (input.action === "arm") {
      if (current.state !== "queued" || !["completed", "publish_ready"].includes(String(row.tistory_input_status))
        || current.fingerprint !== publicationFingerprint(row) || row.tistory_publish?.timing !== "now"
        || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(input.blogName || "")) {
        return privateJson({ error: "원고·입력 결과·발행 직전 상태를 확인하지 못했습니다. 다시 발행하지 않습니다." }, { status: 409 });
      }
      next = { ...next, state: "publishing", runId: input.runId, blogName: input.blogName, armedAt: now };
    } else if (input.action === "published") {
      const url = tistoryPostUrl(input.url, String(current.blogName || ""));
      if (current.state === "published" && url === current.url) return response();
      if (!["publishing", "uncertain"].includes(String(current.state)) || !url) return privateJson({ error: "이 실행의 실제 게시 주소를 확인해 주세요." }, { status: 409 });
      next = { ...next, state: "published", url, publishedAt: now, error: null };
    } else if (input.action === "failed" || input.action === "uncertain") {
      if (current.state === "published") return response();
      if (input.action === "failed" && current.state !== "queued") return privateJson({ error: "이미 발행을 시작한 실행은 실패로 되돌리지 않습니다." }, { status: 409 });
      next = { ...next, state: input.action, checkedAt: now, error: String(input.error || "").slice(0, 500) };
    } else return privateJson({ error: "지원하지 않는 발행 동작입니다." }, { status: 400 });
    const saved = await extensionRpc<boolean>("publication", token, { p_post_id: id, p_run: input.runId, p_prev_state: String(current.state), p_automation: next });
    if (!saved) return privateJson({ error: "다른 요청이 먼저 상태를 바꿨습니다. 결과만 확인하세요." }, { status: 409 });
    return response(next);
  } catch { return privateJson({ error: "발행 결과 처리 중 오류가 발생했습니다. 자동 재발행하지 않습니다." }, { status: 503 }); }
}
