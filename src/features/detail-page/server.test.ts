import { beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({
  getProject: vi.fn(),
  listAssets: vi.fn(),
  listResearchSources: vi.fn(),
  requireWorkspace: vi.fn(),
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/features/projects/server", () => ({ getProject: deps.getProject }));
vi.mock("@/features/assets/server", () => ({ listAssets: deps.listAssets }));
vi.mock("@/features/research-sources/server", () => ({ listResearchSources: deps.listResearchSources }));
vi.mock("@/server/auth/session", () => ({ requireWorkspace: deps.requireWorkspace }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: deps.createSupabaseServerClient }));

import { getDetailPageContext } from "./server";

describe("상세페이지 프로젝트 문맥", () => {
  beforeEach(() => vi.resetAllMocks());

  it("볼 수 없는 프로젝트의 자료, 출처, 프로필은 조회하지 않는다", async () => {
    deps.getProject.mockResolvedValue(null);
    await expect(getDetailPageContext("외부 프로젝트")).resolves.toBeNull();
    expect(deps.listAssets).not.toHaveBeenCalled();
    expect(deps.listResearchSources).not.toHaveBeenCalled();
    expect(deps.createSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("허용된 업무실과 프로젝트에 연결된 자료만 조회한다", async () => {
    deps.getProject.mockResolvedValue({ id: "p1", title: "머그 출시", client_name: "스튜디오" });
    deps.requireWorkspace.mockResolvedValue({ workspace: { id: "w1" } });
    deps.listAssets.mockResolvedValue([{}]);
    deps.listResearchSources.mockResolvedValue([{}, {}]);
    const profile = { version: 2, products: "머그", audience: null, strengths: [], brand_rules: null };
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { company_profile_versions: profile }, error: null }),
    };
    const from = vi.fn().mockReturnValue(query);
    deps.createSupabaseServerClient.mockResolvedValue({ from });

    await expect(getDetailPageContext("p1")).resolves.toEqual({
      title: "머그 출시", clientName: "스튜디오", assetCount: 1, sourceCount: 2, profile,
    });
    expect(deps.listAssets).toHaveBeenCalledWith({ projectId: "p1" });
    expect(deps.listResearchSources).toHaveBeenCalledWith("p1");
    expect(from).toHaveBeenCalledWith("project_profiles");
    expect(query.eq.mock.calls).toEqual([["workspace_id", "w1"], ["project_id", "p1"]]);
  });
});
