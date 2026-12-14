import "server-only";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "@/server/result";
import { createSupabaseAnonClient, createSupabaseServerClient } from "@/server/supabase/server";

/** BUSINESS-INFO-ADMIN-01 공개 바닥글의 사업자 정보(migration 20261211027000). 관리자가 공개를 켜기 전에는 공개 조회가 null */
/** 공개 화면이 캐시할 때 쓸 이름표. 관리자가 저장하면 서버 액션에서 updateTag 로 지운다 */
export const BUSINESS_INFO_TAG = "business-info";

export interface PublicBusinessInfo {
  companyName: string;
  ceoName: string;
  /** 000-00-00000 형식 */
  businessNumber: string;
  address: string;
  /** 비어 있으면 null(화면은 라벨째 생략) */
  phone: string | null;
  email: string | null;
}
export interface AdminBusinessInfo extends PublicBusinessInfo {
  published: boolean;
  revision: number;
  updatedAt: string;
  /** 등록번호가 아직 임시 값(000-00-00000)이면 true. 이때는 공개를 켤 수 없다 */
  provisional: boolean;
}
export interface BusinessInfoInput {
  companyName: string;
  ceoName: string;
  businessNumber: string;
  address: string;
  phone: string;
  email: string;
  published: boolean;
  revision: number;
}

type Row = Record<string, unknown>;
type DbError = { code?: string; message?: string };
type Rpc = { rpc: (fn: string, args?: Row) => PromiseLike<{ data: unknown; error: DbError | null }> };
const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
const toPublic = (r: Row): PublicBusinessInfo => ({
  companyName: String(r.company_name), ceoName: String(r.ceo_name), businessNumber: String(r.business_number),
  address: String(r.address), phone: str(r.phone), email: str(r.email),
});

function dbFail<T>(where: string, error: DbError): Result<T> {
  const [, head, text] = /^\s*([A-Z_]+):\s*(.*)$/.exec(error.message ?? "") ?? [];
  if (head === "VALIDATION") return fail("VALIDATION", `${text}.`);
  if (head === "CONFLICT") return fail("CONFLICT", CONFLICT_MESSAGE);
  if (head === "FORBIDDEN" || error.code === "42501") return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

/** 공개 화면용(로그인 없이). 공개 전이면 data 가 null 이다(바닥글 블록 숨김) */
export async function getPublicBusinessInfo(): Promise<Result<PublicBusinessInfo | null>> {
  const sb = (await createSupabaseAnonClient({ timeoutMs: 4000 })) as unknown as Rpc;
  const { data, error } = await sb.rpc("public_business_info");
  if (error) return dbFail("getPublicBusinessInfo", error);
  return ok(data ? toPublic(data as Row) : null);
}

export async function getAdminBusinessInfo(): Promise<Result<AdminBusinessInfo>> {
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;
  const { data, error } = await sb.rpc("admin_business_info");
  if (error) return dbFail("getAdminBusinessInfo", error);
  const r = (data ?? {}) as Row;
  return ok({ ...toPublic(r), published: r.published === true, revision: Number(r.revision), updatedAt: String(r.updated_at), provisional: r.provisional === true });
}

/** 저장. 검증은 DB 가 하고 VALIDATION 문구를 그대로 돌려준다. 돌려줌: 새 판 */
export async function saveBusinessInfo(v: BusinessInfoInput): Promise<Result<number>> {
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;
  const { data, error } = await sb.rpc("admin_save_business_info", {
    p_company_name: v.companyName, p_ceo_name: v.ceoName, p_business_number: v.businessNumber, p_address: v.address,
    p_phone: v.phone, p_email: v.email, p_published: v.published, p_revision: v.revision,
  });
  return error ? dbFail("saveBusinessInfo", error) : ok(Number(data));
}
