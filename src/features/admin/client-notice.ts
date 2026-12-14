import "server-only";
import { dispatchNotifications } from "@/features/notifications/dispatch";
import { buildMessage, channelReady } from "@/features/notifications/providers";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** FLOW-C3: 관리자가 확인한 뒤 고객에게 보내는 진행 소식 문자(migration 20261211019000). 관리자가 아니면 NOT_FOUND */
export interface ClientNoticePreview {
  phoneMasked: string;
  text: string;
  /** 보낼 수 없는 까닭(화면 문구). 보낼 수 있으면 null */
  blocked: string | null;
  /** 보낼 수 없는 까닭의 코드(화면 분기용). blocked 가 null 이면 null. 모르는 코드는 서버 값 그대로 */
  blockCode: "WITHDRAWN" | "NO_CONSENT" | "NOT_MOBILE" | "NOTHING_VISIBLE" | "TOO_SOON" | "NOT_READY" | (string & {}) | null;
  /** 마지막으로 보낸 것. 결과를 모르면 sending */
  last: { status: "pending" | "sending" | "sent" | "failed"; at: string } | null;
  /** 지금 연결된 계정 중 이용 종료하지 않은 계정 수(관리자 정지 포함). 1 이상이면 이용 종료로 막히지 않는다 */
  activeAccounts: number;
}

const NOT_READY = "문자 발송 준비가 아직 끝나지 않았습니다.";
const BLOCK: Record<string, string> = {
  WITHDRAWN: "고객이 이용을 종료해 문자를 보낼 수 없습니다.",
  NO_CONSENT: "진행 상황 안내에 동의하지 않은 고객이라 보낼 수 없습니다.",
  NOT_MOBILE: "휴대전화 번호가 아니라 문자를 보낼 수 없습니다.",
  NOTHING_VISIBLE: "고객에게 공개한 소식이나 자료가 없습니다.",
  TOO_SOON: "30분 안에 이미 보냈습니다. 잠시 후 다시 보내 주세요.",
};
const blockText = (b: unknown) => (typeof b === "string" ? (BLOCK[b] ?? "지금은 보낼 수 없습니다.") : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const missing = <T>(): Result<T> => fail("NOT_FOUND", "프로젝트를 찾을 수 없습니다.");

async function call(fn: string, id: string): Promise<Result<Record<string, unknown>>> {
  if (!UUID.test(id)) return missing();
  const sb = (await createSupabaseServerClient()) as unknown as {
    rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
  };
  const { data, error } = await sb.rpc(fn, { p_project_id: id });
  if (!error) return ok((data ?? {}) as Record<string, unknown>);
  if (error.code === "42501" || error.code === "P0002") return missing();
  console.error(`[${fn}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

export async function previewClientNotice(projectId: string): Promise<Result<ClientNoticePreview>> {
  const r = await call("admin_preview_client_notice", projectId);
  if (!r.ok) return r;
  const d = r.data;
  return ok({
    phoneMasked: String(d.phone_masked),
    text: buildMessage({ channel: "sms", recipient: "", refCode: String(d.ref_code), summary: "", receivedAt: "", kind: "client_update" }).sms,
    blocked: blockText(d.block) ?? (channelReady("sms") ? null : NOT_READY),
    blockCode: typeof d.block === "string" ? d.block : channelReady("sms") ? null : "NOT_READY",
    last: (d.last ?? null) as ClientNoticePreview["last"],
    activeAccounts: Number(d.active_accounts ?? 0),
  });
}

/** 대기열에 넣고 바로 보낸다. 결과를 확인하지 못하면 sent=false(화면은 「보내는 중」) */
export async function sendClientNotice(projectId: string): Promise<Result<{ sent: boolean }>> {
  if (!channelReady("sms")) return fail("VALIDATION", NOT_READY);
  const r = await call("admin_send_client_notice", projectId);
  if (!r.ok) return r;
  if (r.data.ok !== true) return fail("VALIDATION", blockText(r.data.block) ?? "지금은 보낼 수 없습니다.");
  await dispatchNotifications();
  const after = await call("admin_preview_client_notice", projectId);
  const status = after.ok ? (after.data.last as ClientNoticePreview["last"])?.status : undefined;
  if (status === "failed") return fail("ERROR", "문자를 보내지 못했습니다. 잠시 후 다시 시도해 주세요.");
  return ok({ sent: status === "sent" });
}
