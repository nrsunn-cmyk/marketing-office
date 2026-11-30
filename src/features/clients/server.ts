import "server-only";
import type { ClientInput, CompanyProfileInput } from "@/contracts";
import { requireWorkspace } from "@/server/auth/session";
import { CONFLICT_MESSAGE, escapeLike, fail, fromDbError, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface ClientSummary {
  id: string;
  name: string;
  industry: string | null;
  archived_at: string | null;
  updated_at: string;
}

export interface ClientDetail extends ClientSummary {
  description: string | null;
  revision: number;
}

export interface ProfileVersion {
  id: string;
  version: number;
  products: string | null;
  audience: string | null;
  strengths: string[];
  brand_rules: string | null;
  channel_urls: string[];
  created_at: string;
}

/**
 * 고객 목록. 검색어가 있으면 고객명 또는 업종에 들어 있는 고객을 찾는다(AUDIT-07 C3, 안내 「고객명 또는 업종으로 검색」).
 * PostgREST `or()` 문자열에 검색어를 넣지 않는다(쉼표·괄호·따옴표로 조건을 바꿔치기할 수 있음).
 * 검색은 DB 함수 search_clients 한 번(이름 또는 업종 ILIKE, 이름 순, security invoker 라 고객 표 RLS 그대로).
 * 예전처럼 id 를 모아 .in() 으로 다시 읽으면 일치가 수백 명일 때 주소가 길어져 실패했다(Tester QA-CLIENT-SEARCH-01 D1).
 */
export async function listClients(opts: { q?: string; includeArchived?: boolean } = {}): Promise<ClientSummary[]> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const q = opts.q?.trim();
  if (!q) {
    const query = sb.from("clients").select("id, name, industry, archived_at, updated_at").eq("workspace_id", workspace.id);
    const { data, error } = await (opts.includeArchived ? query : query.is("archived_at", null)).order("name");
    if (error) throw new Error(`고객 목록을 불러오지 못했습니다: ${error.message}`);
    return data as unknown as ClientSummary[];
  }
  const { data, error } = await sb.rpc("search_clients", { p_workspace: workspace.id, p_pattern: `%${escapeLike(q)}%`, p_include_archived: opts.includeArchived === true });
  if (error) throw new Error(`고객 목록을 불러오지 못했습니다: ${error.message}`);
  return (data ?? []) as unknown as ClientSummary[];
}

export async function getClient(id: string): Promise<ClientDetail | null> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("clients")
    .select("id, name, industry, description, archived_at, updated_at, revision")
    .eq("workspace_id", workspace.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`고객을 불러오지 못했습니다: ${error.message}`);
  return data;
}

export async function createClientRecord(input: ClientInput): Promise<Result<{ id: string }>> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("clients")
    .insert({ workspace_id: workspace.id, ...input })
    .select("id")
    .single();
  if (error) return fromDbError("createClient", error);
  return ok(data);
}

/** 낙관적 잠금: 화면이 본 revision과 DB가 같을 때만 저장한다 (T13). */
export async function updateClientRecord(
  id: string,
  expectedRevision: number,
  input: ClientInput,
): Promise<Result<{ revision: number }>> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("clients")
    .update(input)
    .eq("workspace_id", workspace.id)
    .eq("id", id)
    .eq("revision", expectedRevision)
    .select("revision");
  if (error) return fromDbError("updateClient", error);
  if (data.length === 1) return ok(data[0]);
  return (await getClient(id)) ? fail("CONFLICT", CONFLICT_MESSAGE) : fail("NOT_FOUND", "고객을 찾을 수 없습니다.");
}

/** 보관(삭제 대신). 보관된 고객도 과거 결과물은 그대로 남는다. */
export async function setClientArchived(id: string, expectedRevision: number, archived: boolean): Promise<Result<null>> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("clients")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("workspace_id", workspace.id)
    .eq("id", id)
    .eq("revision", expectedRevision)
    .select("id");
  if (error) return fromDbError("archiveClient", error);
  if (data.length === 1) return ok(null);
  return (await getClient(id)) ? fail("CONFLICT", CONFLICT_MESSAGE) : fail("NOT_FOUND", "고객을 찾을 수 없습니다.");
}

export async function listProfileVersions(clientId: string): Promise<ProfileVersion[]> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("company_profile_versions")
    .select("id, version, products, audience, strengths, brand_rules, channel_urls, created_at")
    .eq("workspace_id", workspace.id)
    .eq("client_id", clientId)
    .order("version", { ascending: false });
  if (error) throw new Error(`회사 프로필을 불러오지 못했습니다: ${error.message}`);
  return data;
}

/**
 * 회사 프로필 새 버전 추가 (R06: 과거 버전은 바꾸지 않는다).
 * 동시에 두 번 저장되면 버전 번호 유일 제약이 막고, 한 번 더 시도한다.
 */
/** 보관한 고객에는 새 프로젝트·회사 프로필을 더하지 않는다(AUDIT-07 C1, 문구 AGY 확정). */
export const ARCHIVED_CLIENT_MESSAGE = "보관된 고객입니다. 새 프로젝트나 회사 프로필을 추가하려면 먼저 고객 보관을 해제해 주세요.";

/**
 * 본인 업무실 고객이 있고 보관 상태가 아니면 null, 아니면 화면용 실패 결과.
 * 보관과 추가가 동시에 일어나는 아주 짧은 틈은 막지 않는다(화면도 감추고, 보관은 되돌릴 수 있는 상태라 영향이 작다).
 */
export async function assertClientActive(clientId: string): Promise<Result<never> | null> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("clients")
    .select("archived_at")
    .eq("workspace_id", workspace.id)
    .eq("id", clientId)
    .maybeSingle();
  if (error) return fromDbError("assertClientActive", error);
  if (!data) return fail("NOT_FOUND", "고객을 찾을 수 없습니다.");
  if ((data as { archived_at: string | null }).archived_at !== null) return fail("INVALID_TRANSITION", ARCHIVED_CLIENT_MESSAGE);
  return null;
}

export async function addProfileVersion(clientId: string, input: CompanyProfileInput): Promise<Result<{ version: number }>> {
  const blocked = await assertClientActive(clientId);
  if (blocked) return blocked;
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const latest = await listProfileVersions(clientId);
    const version = (latest[0]?.version ?? 0) + 1;
    const { error } = await sb.from("company_profile_versions").insert({
      workspace_id: workspace.id,
      client_id: clientId,
      version,
      products: input.products,
      audience: input.audience,
      strengths: input.strengths,
      brand_rules: input.brandRules,
      channel_urls: input.channelUrls,
    });
    if (!error) return ok({ version });
    if (error.code !== "23505") return fromDbError("addProfileVersion", error);
  }
  return fail("CONFLICT", CONFLICT_MESSAGE);
}
