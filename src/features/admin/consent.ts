import "server-only";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** ADM-D3 공개 상담 동의 문구 판 목록(migration 20261130014000). 관리자가 아니면 NOT_FOUND */
type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };

export interface ConsentVersion {
  version: string;
  publishedOn: string | null;
  purpose: string | null;
  items: string | null;
  retention: string | null;
  refusal: string | null;
  note: string | null;
  /** 판 원문이 기록돼 있는지(false 면 상담에만 있는 판 이름) */
  known: boolean;
  inquiryCount: number;
}

export async function listConsentVersions(): Promise<Result<ConsentVersion[]>> {
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;
  const { data, error } = await sb.rpc("admin_list_consent_versions");
  if (error) {
    if (error.code === "42501" || /FORBIDDEN|permission denied/.test(error.message ?? "")) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
    console.error("[listConsentVersions]", error.code ?? "UNKNOWN");
    return fail("ERROR", "동의 문구 판을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  const s = (v: unknown) => (typeof v === "string" ? v : null);
  return ok(
    ((Array.isArray(data) ? data : []) as Array<Record<string, unknown>>).map((r) => ({
      version: String(r.version),
      publishedOn: s(r.publishedOn),
      purpose: s(r.purpose),
      items: s(r.items),
      retention: s(r.retention),
      refusal: s(r.refusal),
      note: s(r.note),
      known: r.known === true,
      inquiryCount: Number(r.inquiryCount ?? 0),
    })),
  );
}
