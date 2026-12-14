import "server-only";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "@/server/result";
import { createSupabaseAnonClient, createSupabaseServerClient } from "@/server/supabase/server";

/** LEGAL-ADMIN-01 약관·개인정보 문안(migration 20261211018000). terms 이용약관, privacy 가입 동의, policy 처리방침 */
export const LEGAL_KINDS = ["terms", "policy", "privacy"] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];
export const isLegalKind = (v: unknown): v is LegalKind => (LEGAL_KINDS as readonly unknown[]).includes(v);
export const LEGAL_TITLE_MAX = 100;
export const LEGAL_BODY_MAX = 20_000;
/** 공개 화면이 캐시할 때 쓸 이름표. 게시하면 updateTag 로 지운다 */
export const LEGAL_TAG = "legal-docs";

export interface LegalVersion { version: string; title: string; body: string; effectiveAt: string }
export interface LegalDraft { kind: LegalKind; title: string; body: string; revision: number; updatedAt: string; current: string | null; versions: LegalVersion[] }

type Row = Record<string, unknown>;
type DbError = { code?: string; message?: string };
type Rpc = { rpc: (fn: string, args?: Row) => PromiseLike<{ data: unknown; error: DbError | null }> };
const toVersion = (r: Row): LegalVersion => ({ version: String(r.version), title: String(r.title), body: String(r.body), effectiveAt: String(r.effective_at) });
const admin = async () => (await createSupabaseServerClient()) as unknown as Rpc;

function dbFail<T>(where: string, error: DbError): Result<T> {
  const [, head, text] = /^\s*([A-Z_]+):\s*(.*)$/.exec(error.message ?? "") ?? [];
  if (head === "VALIDATION") return fail("VALIDATION", `${text}.`);
  if (head === "CONFLICT") return fail("CONFLICT", CONFLICT_MESSAGE);
  if (head === "NOT_FOUND" || error.code === "42501") return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

/** 공개 화면용. 게시한 문안이 없으면 data 가 null 이다(화면은 404) */
export async function getPublicLegalDoc(kind: "terms" | "policy"): Promise<Result<LegalVersion | null>> {
  const sb = (await createSupabaseAnonClient({ timeoutMs: 4000 })) as unknown as Rpc;
  const { data, error } = await sb.rpc("public_legal_doc", { p_kind: kind });
  if (error) return dbFail("getPublicLegalDoc", error);
  return ok(data ? toVersion(data as Row) : null);
}

export async function listLegalDrafts(): Promise<Result<LegalDraft[]>> {
  const { data, error } = await (await admin()).rpc("admin_legal_docs");
  if (error) return dbFail("listLegalDrafts", error);
  return ok(
    ((data ?? []) as Row[]).map((r) => ({
      kind: r.kind as LegalKind, title: String(r.title), body: String(r.body), revision: Number(r.revision), updatedAt: String(r.updated_at),
      current: typeof r.current === "string" ? r.current : null, versions: ((r.versions ?? []) as Row[]).map(toVersion),
    })),
  );
}

export async function saveLegalDraft(kind: LegalKind, title: string, body: string, revision: number): Promise<Result<number>> {
  const { data, error } = await (await admin()).rpc("admin_save_legal_draft", { p_kind: kind, p_title: title, p_body: body.replace(/\r\n?/g, "\n"), p_revision: revision });
  return error ? dbFail("saveLegalDraft", error) : ok(Number(data));
}

/** 저장된 초안을 게시한다. effectiveAt 이 null 이면 지금부터. 돌려줌: 판 이름 */
export async function publishLegalDoc(kind: LegalKind, revision: number, effectiveAt: string | null): Promise<Result<string>> {
  const { data, error } = await (await admin()).rpc("admin_publish_legal_doc", { p_kind: kind, p_revision: revision, p_effective_at: effectiveAt });
  return error ? dbFail("publishLegalDoc", error) : ok(String(data));
}
