import "server-only";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * ADM-B2 1단계(migration 20261130013000): 계정 이용 정지·재개·목록. 관리자가 아니면 NOT_FOUND.
 * 주인님 결정(2026-11-30): 데이터는 보관(정지해도 지우지 않는다). 삭제는 2단계에서 따로.
 */
type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const rpcClient = async () => (await createSupabaseServerClient()) as unknown as Rpc;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SUSPEND_REASON_MAX = 200;

function dbFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  const v = /^\s*(VALIDATION|NOT_FOUND):\s*(.+)$/s.exec(m);
  if (v && /[가-힣]/.test(v[2]!)) return fail(v[1] as "VALIDATION" | "NOT_FOUND", v[2]!.trim().replace(/([^.])$/, "$1."));
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

export interface AccountSuspension {
  userId: string;
  email: string | null;
  reason: string | null;
  suspendedAt: string;
  suspendedBy: string | null;
}

export async function listSuspensions(): Promise<Result<AccountSuspension[]>> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_list_suspensions");
  if (error) return dbFail("listSuspensions", error);
  return ok(
    ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      userId: String(r.user_id),
      email: typeof r.email === "string" ? r.email : null,
      reason: typeof r.reason === "string" ? r.reason : null,
      suspendedAt: String(r.suspended_at),
      suspendedBy: typeof r.suspended_by_email === "string" ? r.suspended_by_email : null,
    })),
  );
}

export async function suspendAccount(input: { email: string; reason: string }): Promise<Result<{ userId: string }>> {
  const email = input.email.trim();
  const reason = input.reason.trim();
  if (!email || email.length > 254 || !email.includes("@")) return fail("VALIDATION", "정지할 계정의 이메일을 입력해 주세요.");
  if ([...reason].length > SUSPEND_REASON_MAX) return fail("VALIDATION", `정지 사유는 ${SUSPEND_REASON_MAX}자 이하로 입력해 주세요.`);
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_suspend_account", { p_email: email, p_reason: reason || null });
  if (error) return dbFail("suspendAccount", error);
  return ok({ userId: String((data as { userId?: unknown } | null)?.userId ?? "") });
}

export async function resumeAccount(userId: string): Promise<Result<null>> {
  if (!UUID.test(userId)) return fail("NOT_FOUND", "정지된 계정이 아닙니다.");
  const sb = await rpcClient();
  const { error } = await sb.rpc("admin_resume_account", { p_user_id: userId });
  if (error) return dbFail("resumeAccount", error);
  return ok(null);
}
