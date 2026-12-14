import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { readyChannels, sendOne, type Fetcher, type NotifyChannel } from "./providers";

/**
 * ADM-A3 발송 대기열 처리. 상담 접수 직후(after)·관리자 「지금 보내기」·주기 호출(/api/notify/dispatch)이 부른다.
 * - DB 가 서버 서명(PUBLIC_INQUIRY_SIGNING_KEY 와 같은 비밀값)을 확인한 뒤에만 대기열을 내준다(앱에 service_role 없음).
 * - 키가 있는 채널만 가져간다. 키가 없으면 대기로 남아 키를 넣은 뒤 보낸다.
 * - 서버 기록(console)에는 개수·오류 코드만. 받는 사람·내용은 남기지 않는다.
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const signingKey = () => process.env.PUBLIC_INQUIRY_SIGNING_KEY?.trim() || "";
const sign = (key: string, msg: string) => createHmac("sha256", key).update(msg, "utf8").digest("hex");

export interface DispatchResult {
  claimed: number;
  sent: number;
  failed: number;
  /** 키가 있는 채널 */
  channels: NotifyChannel[];
  skipped?: "no_signing_key" | "no_channel" | "db_error";
}

export async function dispatchNotifications(opts: { limit?: number; env?: Record<string, string | undefined>; fetcher?: Fetcher } = {}): Promise<DispatchResult> {
  const env = opts.env ?? process.env;
  const channels = readyChannels(env);
  // client_sms: 고객에게 가는 문자(관리자가 「보내기」를 누른 것만 대기열에 있다, 20261211019000)
  const claim = channels.includes("sms") ? [...channels, "client_sms"] : channels;
  const key = (env.PUBLIC_INQUIRY_SIGNING_KEY ?? signingKey()).trim();
  if (!key) return { claimed: 0, sent: 0, failed: 0, channels, skipped: "no_signing_key" };
  if (channels.length === 0) return { claimed: 0, sent: 0, failed: 0, channels, skipped: "no_channel" };
  const limit = Math.min(50, Math.max(1, Math.trunc(opts.limit ?? 20)));
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;

  const at = Date.now();
  const nonce = randomUUID();
  const { data, error } = await sb.rpc("notify_claim", {
    p_channels: claim,
    p_limit: limit,
    p_signed_at: at,
    p_nonce: nonce,
    p_signature: sign(key, `notify_claim|${at}|${nonce}|${claim.join(",")}|${limit}`),
  });
  if (error) {
    console.error("[dispatchNotifications]", error.code ?? "UNKNOWN");
    return { claimed: 0, sent: 0, failed: 0, channels, skipped: "db_error" };
  }
  const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    const toClient = r.channel === "client_sms";
    const err = await sendOne(
      {
        channel: toClient ? "sms" : (r.channel as NotifyChannel), recipient: String(r.recipient), refCode: String(r.ref_code), summary: String(r.summary ?? ""), receivedAt: String(r.received_at),
        kind: toClient ? "client_update" : r.kind === "client_feedback" ? "client_feedback" : "inquiry_new", itemCount: Number(r.item_count ?? 1),
      },
      { env, fetcher: opts.fetcher },
    );
    const ok = err === null;
    if (ok) sent++;
    else failed++;
    const at2 = Date.now();
    const n2 = randomUUID();
    const id = String(r.id);
    const rep = await sb.rpc("notify_report", { p_id: id, p_ok: ok, p_error: err, p_signed_at: at2, p_nonce: n2, p_signature: sign(key, `notify_report|${at2}|${n2}|${id}|${ok}`) });
    if (rep.error) console.error("[dispatchNotifications report]", rep.error.code ?? "UNKNOWN");
  }
  if (failed) console.error("[dispatchNotifications]", `failed=${failed}`);
  return { claimed: rows.length, sent, failed, channels };
}
