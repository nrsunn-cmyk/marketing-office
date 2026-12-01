import "server-only";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import type { ExternalChannelKey } from "./channels";

/**
 * DEC24-CHANNEL-OPTIONS-01 광고·SNS 연동 설정 화면 1안용 서버 함수(migration 20261201008000).
 * - 키 값은 절대 내려주지 않는다(keySaved 만).
 * - 화면 상태 배지는 계산값: displayStatus(아래) — 외부 실행 정지(DEC-P4-HOLD-01) 여부는 화면에 넘기는 held 값으로 반영.
 * - 키·별칭·실행 주소·한도 저장은 기존 saveChannelConnection(upsert_channel_connection), 끊기는 disconnectChannelConnection 그대로.
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };

export type AccessScope = "read_only" | "execute";
export type MetricsSchedule = "off" | "daily";
export const PAID_CHANNELS: ExternalChannelKey[] = ["search_ad", "social_api"];

export interface ChannelSetting {
  channel: ExternalChannelKey;
  status: "disconnected" | "connected" | "error";
  keySaved: boolean;
  accountLabel: string;
  externalAccountHint: string;
  accessScope: AccessScope;
  metricsSchedule: MetricsSchedule;
  monthlyBudgetWon: number;
  perRunLimitWon: number;
  lastCheckedAt: string | null;
  lastErrorCode: string | null;
  updatedAt: string | null;
}

/** 인계서 상태 배지 5종 중 하나(키 등록됨은 keySaved 로 따로 붙인다) */
export type DisplayStatus = "not_connected" | "hold_blocked" | "connected_readonly" | "connected_active";
export function displayStatus(s: Pick<ChannelSetting, "status" | "keySaved" | "accessScope">, held: boolean): DisplayStatus {
  if (s.status === "disconnected" || !s.keySaved) return "not_connected";
  if (s.accessScope === "execute") return held ? "hold_blocked" : "connected_active";
  return "connected_readonly";
}

function dbFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /NOT_AUTHENTICATED/.test(m)) return fail("NOT_FOUND", "로그인이 필요합니다.");
  const v = /^\s*VALIDATION:\s*(?:[a-z_]+:\s*)?(.+)$/s.exec(m);
  if (v && /[가-힣]/.test(v[1]!)) return fail("VALIDATION", v[1]!.trim().replace(/([^.])$/, "$1."));
  if (/^\s*NOT_FOUND:\s*(.+)$/s.test(m)) return fail("NOT_FOUND", "먼저 채널을 연결(키 저장)해 주세요.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "설정을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

const isChannel = (v: unknown): v is ExternalChannelKey => v === "crm" || v === "search_ad" || v === "social_api";
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const str = (v: unknown) => (typeof v === "string" ? v : null);

export async function listChannelSettings(): Promise<Result<ChannelSetting[]>> {
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;
  const { data, error } = await sb.rpc("list_channel_connection_settings");
  if (error) return dbFail("listChannelSettings", error);
  return ok(
    ((Array.isArray(data) ? data : []) as Array<Record<string, unknown>>).filter((r) => isChannel(r.channel)).map((r) => ({
      channel: r.channel as ExternalChannelKey,
      status: r.status === "connected" || r.status === "error" ? r.status : "disconnected",
      keySaved: r.key_saved === true,
      accountLabel: String(r.account_label ?? ""),
      externalAccountHint: String(r.external_account_hint ?? ""),
      accessScope: r.access_scope === "execute" ? "execute" : "read_only",
      metricsSchedule: r.metrics_schedule === "daily" ? "daily" : "off",
      monthlyBudgetWon: num(r.monthly_budget_won),
      perRunLimitWon: num(r.per_run_limit_won),
      lastCheckedAt: str(r.last_checked_at),
      lastErrorCode: str(r.last_error_code),
      updatedAt: str(r.updated_at),
    })),
  );
}

/** 허용 범위·외부 계정 ID·성과 자동 수집 저장. 외부 계정 ID 를 비우면 기존 값 유지(화면은 가린 값만 보이므로) */
export async function saveChannelOptions(input: { channel: string; accessScope: string; externalAccountId?: string; metricsSchedule: string }): Promise<Result<{ externalAccountHint: string }>> {
  if (!isChannel(input.channel)) return fail("VALIDATION", "외부 채널을 골라 주세요.");
  if (input.accessScope !== "read_only" && input.accessScope !== "execute") return fail("VALIDATION", "허용 범위를 골라 주세요.");
  if (input.metricsSchedule !== "off" && input.metricsSchedule !== "daily") return fail("VALIDATION", "성과 자동 수집을 골라 주세요.");
  const id = (input.externalAccountId ?? "").trim();
  if (id.length > 80 || (id && !/^[A-Za-z0-9._@-]+$/.test(id))) return fail("VALIDATION", "외부 계정 ID 는 영문·숫자·- _ . @ 80자까지입니다.");
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;
  const { data, error } = await sb.rpc("set_channel_connection_options", {
    p_channel: input.channel,
    p_access_scope: input.accessScope,
    p_external_account_id: id || null,
    p_metrics_schedule: input.metricsSchedule,
  });
  if (error) return dbFail("saveChannelOptions", error);
  return ok({ externalAccountHint: String((data as Record<string, unknown> | null)?.external_account_hint ?? "") });
}
