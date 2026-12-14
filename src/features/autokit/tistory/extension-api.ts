import "server-only";
import { createClient } from "@/features/autokit/shared/supabase";
import { privateJson } from "./utils/privateResponse";
import { LEASE_MS } from "./utils/extensionTask";

/** 크롬 확장 요청의 공통 처리: 연결 코드만 믿고, DB 함수가 코드 주인 것만 다룬다(관리자 키 없음). 블로그와 같은 방식. */
export function extensionToken(request: Request): string | null {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  return /^pat_[0-9a-f]{64}$/.test(token) ? token : null;
}
export const unauthorized = () => privateJson({ error: "유효하지 않은 연결 코드입니다. 설정 화면에서 다시 연결해 주세요." }, { status: 401 });

/** 연결 코드가 틀리면 null 을 준다. */
export async function extensionRpc<T>(name: string, token: string, args: Record<string, unknown> = {}): Promise<T | null> {
  const { data, error } = await (await createClient()).rpc(`autokit_tistory_ext_${name}`, { p_token: token, ...args });
  if (error) {
    console.error(`[autokit tistory ext ${name}]`, error.code);
    throw new Error("DB");
  }
  return data as T | null;
}

const ANSWERS: Record<string, [number, string]> = {
  unauthorized: [401, "유효하지 않은 연결 코드입니다."],
  not_found: [404, "기록할 수 있는 내 글을 찾지 못했습니다."],
  superseded: [409, "이 실행은 더 이상 유효하지 않습니다. 웹에서 글이 다시 보내졌거나 이미 끝났습니다."],
  conflict: [409, "이 글의 현재 상태에서는 이 결과를 기록할 수 없습니다."],
  auto: [409, "자동 발행 실행의 결과는 발행 기록으로 확인합니다."],
};

export async function handleReport(request: Request, rawId: string, kind: "heartbeat" | "input-result") {
  const token = extensionToken(request);
  if (!token) return unauthorized();
  const id = Number(rawId);
  const body = (await request.json().catch(() => null)) as { status?: unknown; error?: unknown; runId?: unknown } | null;
  const status = kind === "heartbeat" ? "alive" : String(body?.status ?? "");
  const runId = String(body?.runId ?? "");
  if (!Number.isSafeInteger(id) || id <= 0 || !/^[0-9a-f-]{36}$/i.test(runId) || (kind === "input-result" && !["in_progress", "completed", "publish_ready", "failed"].includes(status)))
    return privateJson({ error: "잘못된 요청입니다." }, { status: 400 });
  try {
    const answer = (await extensionRpc<string>("report", token, { p_post_id: id, p_run: runId, p_status: status, p_error: typeof body?.error === "string" ? body.error : null })) ?? "unauthorized";
    if (answer !== "ok") {
      const [code, error] = ANSWERS[answer] ?? [503, "기록하지 못했습니다."];
      return privateJson({ error, superseded: answer === "superseded" }, { status: code });
    }
  } catch {
    return privateJson({ error: "상태를 기록하지 못했습니다." }, { status: 503 });
  }
  return kind === "heartbeat" ? privateJson({ ok: true, leaseSeconds: LEASE_MS / 1000 }) : privateJson({ success: true, persisted: true, postId: id, status, runId });
}
