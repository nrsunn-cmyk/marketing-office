import "server-only";
import { after } from "next/server";
import { decryptKey } from "./crypto";
import { setDispatchJobEnabled } from "./cron-job-org";
import { dispatchUrl, type SchedulerProgram } from "./scheduler";
import { createClient } from "./supabase";

/**
 * 예약 발행 실행 주소의 공통 처리. 로그인이 없으므로 예약 전용 토큰만 믿고, DB 함수가 토큰 주인의 예약 글만 내준다(관리자 키 없음).
 * cron-job.org 는 30초 안에 답이 없으면 실패로 보므로 먼저 답하고 발행은 이어서 한다.
 */
type Claim<P> = { userId: string; paused: boolean; cronKey: string | null; cronKeyOwner: string | null; account: unknown; posts: P[] };

export async function handleDispatch<P extends { id: string }>(
  request: Request,
  program: SchedulerProgram,
  publish: (post: P, claim: Claim<P>) => Promise<Record<string, unknown>>,
): Promise<Response> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  const headers = { "cache-control": "no-store" };
  if (!/^ak_[0-9a-f]{64}$/.test(token)) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const sb = await createClient();
  const { data, error } = await sb.rpc(`autokit_${program}_claim`, { p_token: token });
  if (error) {
    console.error(`[autokit ${program} dispatch]`, error.code);
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
  const claim = data as Claim<P> | null;
  if (!claim) return Response.json({ error: "unauthorized" }, { status: 401, headers });

  after(async () => {
    for (const post of claim.posts) {
      let result: Record<string, unknown>;
      try {
        result = { ok: true, ...(await publish(post, claim)) };
      } catch (e) {
        result = { ok: false, error: e instanceof Error ? e.message : "게시에 실패했습니다." };
      }
      const r = await sb.rpc(`autokit_${program}_finish`, { p_token: token, p_post_id: post.id, p_result: result });
      if (r.error) console.error(`[autokit ${program} finish]`, r.error.code);
    }
    try {
      await stopIfIdle(program, token, claim);
    } catch (e) {
      console.error(`[autokit ${program} idle]`, e instanceof Error ? e.message : e);
    }
  });
  return Response.json({ accepted: true, posts: claim.posts.length }, { headers });

  async function stopIfIdle(p: SchedulerProgram, t: string, c: Claim<P>) {
    if (!c.cronKey) return;
    const key = decryptKey(c.cronKey, `${c.cronKeyOwner}:cronjob_org_api_key`) // 공용 키라 저장한 관리자 id 로 푼다;
    const idle = async () => (await sb.rpc(`autokit_${p}_idle`, { p_token: t })).data === true;
    if (!c.paused && !(await idle())) return;
    await setDispatchJobEnabled(key, dispatchUrl(p), false);
    // 끄는 사이 새 예약이 들어왔으면 다시 켠다
    if (!c.paused && !(await idle())) await setDispatchJobEnabled(key, dispatchUrl(p), true);
  }
}
