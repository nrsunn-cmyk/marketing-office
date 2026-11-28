import "server-only";
import type { ProjectDetailsInput, ProjectInput } from "@/contracts";
import { canTransition, isState, type ProjectStatus } from "@/domain/state";
import { assertClientActive } from "@/features/clients/server";
import { requireWorkspace } from "@/server/auth/session";
import { CONFLICT_MESSAGE, fail, fromDbError, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface ProjectSummary {
  id: string;
  title: string;
  kind: string;
  status: string;
  due_at: string | null;
  client_id: string | null;
  client_name: string | null;
}

export interface ProjectDetail extends ProjectSummary {
  budget_won: number | null;
  revision: number;
  profile_version: number | null;
}

const SUMMARY = "id, title, kind, status, due_at, client_id, clients(name)";

type Row = {
  id: string;
  title: string;
  kind: string;
  status: string;
  due_at: string | null;
  client_id: string | null;
  clients: { name: string } | null;
};

const toSummary = (r: Row): ProjectSummary => ({
  id: r.id,
  title: r.title,
  kind: r.kind,
  status: r.status,
  due_at: r.due_at,
  client_id: r.client_id,
  client_name: r.clients?.name ?? null,
});

export async function listProjects(opts: { clientId?: string } = {}): Promise<ProjectSummary[]> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  let query = sb.from("projects").select(SUMMARY).eq("workspace_id", workspace.id).order("created_at", { ascending: false });
  if (opts.clientId) query = query.eq("client_id", opts.clientId);
  const { data, error } = await query;
  if (error) throw new Error(`프로젝트 목록을 불러오지 못했습니다: ${error.message}`);
  return (data as Row[]).map(toSummary);
}

export async function getProject(id: string): Promise<ProjectDetail | null> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("projects")
    .select(`${SUMMARY}, budget_won, revision`)
    .eq("workspace_id", workspace.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`프로젝트를 불러오지 못했습니다: ${error.message}`);
  if (!data) return null;
  const row = data as Row & { budget_won: number | null; revision: number };
  const { data: profile } = await sb
    .from("project_profiles")
    .select("company_profile_versions(version)")
    .eq("project_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const pv = (profile as { company_profile_versions: { version: number } | null } | null)?.company_profile_versions;
  return { ...toSummary(row), budget_won: row.budget_won, revision: row.revision, profile_version: pv?.version ?? null };
}

/**
 * 프로젝트 생성. 고객 프로젝트는 그 시점의 최신 회사 프로필 버전을 연결해 둔다
 * (나중에 프로필을 고쳐도 이 프로젝트가 쓰던 버전을 알 수 있다, R06).
 */
export async function createProjectRecord(input: ProjectInput): Promise<Result<{ id: string }>> {
  if (input.kind === "client" && input.clientId) {
    const blocked = await assertClientActive(input.clientId);
    if (blocked) return blocked;
  }
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("projects")
    .insert({
      workspace_id: workspace.id,
      client_id: input.clientId,
      kind: input.kind,
      title: input.title,
      budget_won: input.budgetWon,
      due_at: input.dueAt,
    })
    .select("id")
    .single();
  if (error) return fromDbError("createProject", error);

  if (input.kind === "client" && input.clientId) {
    const { data: latest } = await sb
      .from("company_profile_versions")
      .select("id")
      .eq("client_id", input.clientId)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latest) {
      const { error: linkError } = await sb.from("project_profiles").insert({
        workspace_id: workspace.id,
        project_id: data.id,
        client_id: input.clientId,
        company_profile_version_id: latest.id,
      });
      if (linkError) console.error("[createProject] 프로필 연결 실패:", linkError.code, linkError.message);
    }
  }
  return ok(data);
}

export async function changeProjectStatus(id: string, expectedRevision: number, to: string): Promise<Result<null>> {
  const project = await getProject(id);
  if (!project) return fail("NOT_FOUND", "프로젝트를 찾을 수 없습니다.");
  if (!isState("project", to) || !canTransition("project", project.status as ProjectStatus, to)) {
    return fail("INVALID_TRANSITION", "지금 상태에서는 그 상태로 바꿀 수 없습니다.");
  }
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("projects")
    .update({ status: to })
    .eq("workspace_id", workspace.id)
    .eq("id", id)
    .eq("revision", expectedRevision)
    .select("id");
  if (error) return fromDbError("changeProjectStatus", error);
  return data.length === 1 ? ok(null) : fail("CONFLICT", CONFLICT_MESSAGE);
}

/**
 * 프로젝트 제목·예산·납기 수정(AUDIT-06 D1, PROJECT-EDIT-BACKEND-01). migration 없이 로그인 토큰으로 직접 고친다.
 * - 본인 업무실(RLS projects_update + workspace 조건)·기대 revision 일 때만 바뀐다. revision 은 DB 트리거가 1 올린다.
 * - 보관(archived) 프로젝트는 읽기 전용이라 고치지 않는다(다른 쓰기 RPC 와 같은 규칙).
 * - 0행이면 다시 읽어 없음·보관·먼저 수정됨을 구분한다.
 */
export async function updateProjectDetails(
  id: string,
  expectedRevision: number,
  input: ProjectDetailsInput,
): Promise<Result<{ revision: number }>> {
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("projects")
    .update({ title: input.title, budget_won: input.budgetWon, due_at: input.dueAt })
    .eq("workspace_id", workspace.id)
    .eq("id", id)
    .eq("revision", expectedRevision)
    .neq("status", "archived")
    .select("id, revision");
  if (error) return fromDbError("updateProjectDetails", error);
  const rows = data as Array<{ id: string; revision: number }>;
  if (rows.length === 1) return ok({ revision: rows[0].revision });
  const project = await getProject(id);
  if (!project) return fail("NOT_FOUND", "프로젝트를 찾을 수 없습니다.");
  if (project.status === "archived") return fail("INVALID_TRANSITION", "보관된 프로젝트는 고칠 수 없습니다. 보관을 푼 뒤 다시 시도해 주세요.");
  return fail("CONFLICT", CONFLICT_MESSAGE);
}

// ─────────────────────────────────────────────
// 프로필 없이 만든 고객 프로젝트에 최신 프로필 연결 (AUDIT-05 C1-2, PROJECT-PROFILE-LINK-BACKEND-01)
// project_profiles 는 연결 이력을 쌓기만 하는 표다. 연결이 한 줄도 없는 프로젝트에만 최신 판을 한 줄 넣는다.
// 이미 연결된 프로젝트는 새 판이 나와도 그대로 둔다(R06: 그 프로젝트가 쓰던 판을 유지).
// 부르는 곳(프로젝트 화면 단추 / 프로필 저장 뒤 자동)은 주인님·Master 결정 뒤 붙인다. projectId 를 주면 그 한 건만 본다.
// 동시에 두 번 불리면 같은 판이 두 줄 들어갈 수 있다. 읽는 쪽은 최신 한 줄만 쓰므로 결과는 같다.
// ─────────────────────────────────────────────
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function linkLatestProfileToUnlinkedProjects(
  clientId: string,
  opts: { projectId?: string } = {},
): Promise<Result<{ linked: number; versionId: string | null }>> {
  if (!UUID_RE.test(clientId) || (opts.projectId !== undefined && !UUID_RE.test(opts.projectId))) {
    return fail("NOT_FOUND", "고객이나 프로젝트를 찾을 수 없습니다.");
  }
  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();

  const { data: latest, error: latestError } = await sb
    .from("company_profile_versions")
    .select("id")
    .eq("workspace_id", workspace.id)
    .eq("client_id", clientId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) return fromDbError("linkLatestProfile.latest", latestError);
  if (!latest) return ok({ linked: 0, versionId: null });

  // 보관(읽기 전용) 프로젝트는 연결하지 않는다. 다른 쓰기 RPC 들의 status <> 'archived' 와 같다(Tester QA-PROJECT-PROFILE-LINK-01 경미 1)
  let projectQuery = sb
    .from("projects")
    .select("id")
    .eq("workspace_id", workspace.id)
    .eq("client_id", clientId)
    .eq("kind", "client")
    .neq("status", "archived");
  if (opts.projectId) projectQuery = projectQuery.eq("id", opts.projectId);
  const { data: projects, error: projectError } = await projectQuery;
  if (projectError) return fromDbError("linkLatestProfile.projects", projectError);
  const ids = ((projects ?? []) as Array<{ id: string }>).map((p) => p.id);
  if (ids.length === 0) return ok({ linked: 0, versionId: latest.id });

  const { data: links, error: linkReadError } = await sb.from("project_profiles").select("project_id").eq("workspace_id", workspace.id).in("project_id", ids);
  if (linkReadError) return fromDbError("linkLatestProfile.links", linkReadError);
  const linked = new Set(((links ?? []) as Array<{ project_id: string }>).map((l) => l.project_id));
  const missing = ids.filter((id) => !linked.has(id));
  if (missing.length === 0) return ok({ linked: 0, versionId: latest.id });

  const { error: insertError } = await sb.from("project_profiles").insert(
    missing.map((projectId) => ({ workspace_id: workspace.id, project_id: projectId, client_id: clientId, company_profile_version_id: latest.id })),
  );
  if (insertError) return fromDbError("linkLatestProfile.insert", insertError);
  return ok({ linked: missing.length, versionId: latest.id });
}
