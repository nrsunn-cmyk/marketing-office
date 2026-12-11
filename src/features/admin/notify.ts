import "server-only";
import { readyChannels, type NotifyChannel } from "@/features/notifications/providers";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { isAdmin } from "./server";

/**
 * ADM-A3 관리자: 새 상담 알림 받는 사람 설정·최근 알림·다시 보내기·지금 보내기(migration 20261130012000).
 * 관리자가 아니면 NOT_FOUND. 키는 있음/없음만 알려 준다(값은 보이지 않는다).
 */
type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const rpcClient = async () => (await createSupabaseServerClient()) as unknown as Rpc;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function dbFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  const v = /^\s*VALIDATION:\s*(.+)$/s.exec(m);
  if (v && /[가-힣]/.test(v[1]!)) return fail("VALIDATION", v[1]!.trim().replace(/([^.])$/, "$1."));
  if (/^\s*CONFLICT:/.test(m)) return fail("CONFLICT", "다른 관리자가 먼저 알림 설정을 바꿨습니다. 새로 고친 뒤 다시 시도해 주세요.");
  if (/^\s*NOT_FOUND:/.test(m)) return fail("NOT_FOUND", "다시 보낼 알림을 찾을 수 없습니다.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

export interface NotifySettings {
  emailEnabled: boolean;
  smsEnabled: boolean;
  kakaoEnabled: boolean;
  emailTo: string[];
  phoneTo: string[];
  revision: number;
  updatedAt: string;
  /** 키가 들어 있는 채널(값은 모름) */
  ready: Record<NotifyChannel, boolean>;
}

export async function getNotifySettings(): Promise<Result<NotifySettings>> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_get_notify_settings");
  if (error) return dbFail("getNotifySettings", error);
  const d = (data ?? {}) as Record<string, unknown>;
  const arr = (x: unknown) => (Array.isArray(x) ? x.map(String) : []);
  const ready = readyChannels();
  return ok({
    emailEnabled: d.emailEnabled === true,
    smsEnabled: d.smsEnabled === true,
    kakaoEnabled: d.kakaoEnabled === true,
    emailTo: arr(d.emailTo),
    phoneTo: arr(d.phoneTo),
    revision: Number(d.revision ?? 1),
    updatedAt: String(d.updatedAt ?? ""),
    ready: { email: ready.includes("email"), sms: ready.includes("sms"), kakao: ready.includes("kakao") },
  });
}

/** 받는 사람은 줄바꿈·쉼표로 나눈 글자에서 받는다 */
export const splitList = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

export async function saveNotifySettings(input: {
  emailEnabled: boolean;
  smsEnabled: boolean;
  kakaoEnabled: boolean;
  emailTo: string[];
  phoneTo: string[];
  revision: number;
}): Promise<Result<{ revision: number }>> {
  if (!Number.isInteger(input.revision)) return fail("VALIDATION", "화면을 새로 고친 뒤 다시 시도해 주세요.");
  if (input.emailTo.length > 5 || input.phoneTo.length > 5) return fail("VALIDATION", "받는 사람은 채널마다 5명까지입니다.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_set_notify_settings", {
    p_email_enabled: input.emailEnabled,
    p_sms_enabled: input.smsEnabled,
    p_kakao_enabled: input.kakaoEnabled,
    p_email_to: input.emailTo,
    p_phone_to: input.phoneTo,
    p_revision: input.revision,
  });
  if (error) return dbFail("saveNotifySettings", error);
  return ok({ revision: Number((data as { revision?: unknown } | null)?.revision ?? input.revision + 1) });
}

export interface NotifyRow {
  id: string;
  refCode: string;
  /** client_sms: 고객에게 보낸 진행 소식 문자 */
  channel: NotifyChannel | "client_sms";
  recipient: string;
  status: "pending" | "sending" | "sent" | "failed";
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
  canRetry: boolean;
}

export async function listNotifyOutbox(limit = 30): Promise<Result<NotifyRow[]>> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_list_notify_outbox", { p_limit: Math.min(100, Math.max(1, Math.trunc(limit))) });
  if (error) return dbFail("listNotifyOutbox", error);
  return ok(
    ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      refCode: String(r.ref_code),
      channel: r.channel as NotifyRow["channel"],
      recipient: r.channel === "client_sms" ? "고객" : String(r.recipient),
      status: r.status as NotifyRow["status"],
      attempts: Number(r.attempts ?? 0),
      lastError: typeof r.last_error === "string" ? r.last_error : null,
      createdAt: String(r.created_at),
      sentAt: typeof r.sent_at === "string" ? r.sent_at : null,
      canRetry: r.can_retry === true,
    })),
  );
}

export async function retryNotify(id: string): Promise<Result<null>> {
  if (!UUID.test(id)) return fail("NOT_FOUND", "다시 보낼 알림을 찾을 수 없습니다.");
  const sb = await rpcClient();
  const { error } = await sb.rpc("admin_retry_notify", { p_id: id });
  if (error) return dbFail("retryNotify", error);
  return ok(null);
}

/** 관리자 「지금 보내기」: 관리자인지 먼저 확인한 뒤 대기열을 처리한다 */
export async function dispatchNowAsAdmin(): Promise<Result<{ sent: number; failed: number; claimed: number; channels: NotifyChannel[]; skipped?: string }>> {
  if (!(await isAdmin())) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  const { dispatchNotifications } = await import("@/features/notifications/dispatch");
  return ok(await dispatchNotifications());
}
