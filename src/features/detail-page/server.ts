import "server-only";
import { listAssets } from "@/features/assets/server";
import { getProject } from "@/features/projects/server";
import { listResearchSources } from "@/features/research-sources/server";
import type { TaskDetail } from "@/features/tasks/server";
import { requireWorkspace } from "@/server/auth/session";
import { createSupabaseServerClient } from "@/server/supabase/server";

type ProjectProfile = Omit<NonNullable<TaskDetail["profile"]>, "id" | "channel_urls">;

export async function getDetailPageContext(projectId: string) {
  const project = await getProject(projectId);
  if (!project) return null;

  const { workspace } = await requireWorkspace();
  const sb = await createSupabaseServerClient();
  const [assets, sources, profile] = await Promise.all([
    listAssets({ projectId: project.id }),
    listResearchSources(project.id),
    sb.from("project_profiles")
      .select("company_profile_versions(version, products, audience, strengths, brand_rules)")
      .eq("workspace_id", workspace.id)
      .eq("project_id", project.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (profile.error) throw new Error("프로젝트에 연결된 회사 프로필을 불러오지 못했습니다.");

  const linkedProfile = profile.data as { company_profile_versions: ProjectProfile | null } | null;
  return {
    title: project.title,
    clientName: project.client_name,
    assetCount: assets.length,
    sourceCount: sources.length,
    profile: linkedProfile?.company_profile_versions ?? null,
  };
}
