import "server-only";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * ADM-A2(migration 20261130011000): 공개 상담 → 관리자(주인님) 업무실의 고객·프로젝트로 옮기기.
 * - 주인님 결정(2026-11-30): 옮길 업무실은 주인님 업무실 하나 → 지금 로그인한 관리자가 주인인 업무실.
 * - 한 상담은 한 번만. 다시 부르면 처음 결과(created=false). 상담 내용은 고객 설명에 글자로 복사된다.
 * - 관리자가 아니면 NOT_FOUND. 서버 기록에는 오류 코드만.
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const rpcClient = async () => (await createSupabaseServerClient()) as unknown as Rpc;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CONVERT_NAME_MAX = 200;

function dbFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  const v = /^\s*VALIDATION:\s*(.+)$/s.exec(m);
  if (v && /[가-힣]/.test(v[1]!)) return fail("VALIDATION", v[1]!.trim().replace(/([^.])$/, "$1."));
  if (/^\s*NOT_FOUND:/.test(m)) return fail("NOT_FOUND", "상담 접수를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

export interface InquiryConversion {
  clientId: string;
  projectId: string;
  convertedAt: string;
  convertedBy: string | null;
}

/** 옮긴 결과(아직이면 null) */
export async function getInquiryConversion(inquiryId: string): Promise<Result<InquiryConversion | null>> {
  if (!UUID.test(inquiryId)) return fail("NOT_FOUND", "상담 접수를 찾을 수 없습니다.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_public_inquiry_conversion", { p_inquiry_id: inquiryId });
  if (error) return dbFail("getInquiryConversion", error);
  if (!data || typeof data !== "object") return ok(null);
  const d = data as Record<string, unknown>;
  return ok({ clientId: String(d.clientId), projectId: String(d.projectId), convertedAt: String(d.convertedAt), convertedBy: typeof d.convertedBy === "string" ? d.convertedBy : null });
}

/** 옮기기. 이름·제목을 비우면 상담 값으로 채운다 */
export async function convertInquiry(input: {
  inquiryId: string;
  clientName?: string;
  projectTitle?: string;
}): Promise<Result<{ clientId: string; projectId: string; created: boolean }>> {
  const name = (input.clientName ?? "").trim();
  const title = (input.projectTitle ?? "").trim();
  if ([...name].length > CONVERT_NAME_MAX) return fail("VALIDATION", "고객 이름은 200자 이하로 입력해 주세요.");
  if ([...title].length > CONVERT_NAME_MAX) return fail("VALIDATION", "프로젝트 제목은 200자 이하로 입력해 주세요.");
  if (!UUID.test(input.inquiryId)) return fail("NOT_FOUND", "상담 접수를 찾을 수 없습니다.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_convert_public_inquiry", { p_inquiry_id: input.inquiryId, p_client_name: name || null, p_project_title: title || null });
  if (error) return dbFail("convertInquiry", error);
  const d = (data ?? {}) as Record<string, unknown>;
  if (!d.clientId || !d.projectId) return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  return ok({ clientId: String(d.clientId), projectId: String(d.projectId), created: d.created === true });
}

/** 고른 상담 가운데 업무실 고객으로 옮긴 것(전화번호 일괄 삭제 화면 안내용) */
export async function listConversionsFor(inquiryIds: string[]): Promise<Result<Array<{ inquiryId: string; clientId: string; clientName: string }>>> {
  const ids = inquiryIds.filter((x) => UUID.test(x)).slice(0, 500);
  if (ids.length === 0) return ok([]);
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_conversions_for_inquiries", { p_ids: ids });
  if (error) return dbFail("listConversionsFor", error);
  return ok(((data ?? []) as Array<Record<string, unknown>>).map((r) => ({ inquiryId: String(r.inquiry_id), clientId: String(r.client_id), clientName: String(r.client_name ?? "") })));
}
