import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./image/api/analyses/route";
import { DELETE } from "./image/api/analyses/[id]/route";
import { deleteProjectAction, listProjectsAction } from "@/features/autokit/video/lib/actions/projects";

const id = "12345678-1234-4123-8123-123456789012";
const old = { id, created_at: "2020-01-01T00:00:00Z", image_path: "owner/original.png" };
const query = {
  range: vi.fn().mockResolvedValue({ data: [old] }),
  select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
  limit: vi.fn().mockResolvedValue({ data: [old] }), maybeSingle: vi.fn().mockResolvedValue({ data: old }),
  delete: vi.fn().mockReturnThis(), remove: vi.fn(), createSignedUrls: vi.fn().mockResolvedValue({ data: [] }),
};
vi.mock("server-only", () => ({}));
vi.mock("@/features/autokit/shared/access", () => ({ requireProgramAccess: async () => ({ id: "owner" }) }));
vi.mock("@/features/autokit/image/lib/dna/apiGuard", () => ({
  authorize: async () => ({ ok: true, auth: { user: { id: "owner" } } }),
}));
vi.mock("@/features/autokit/shared/supabase", () => ({
  createClient: async () => ({ from: () => query }),
  createAdminClient: async () => ({ storage: { from: () => query } }),
}));
beforeEach(() => { vi.clearAllMocks(); });

it("보관함을 열면 오래된 이미지와 영상 프로젝트를 삭제하지 않고 표시한다", async () => {
  expect(await (await GET()).json()).toMatchObject({ analyses: [{ id }] });
  expect(await listProjectsAction()).toMatchObject({ success: true, data: [{ id }] });
  expect(query.delete).not.toHaveBeenCalled();
  expect(query.remove).not.toHaveBeenCalled();
});

it("100건을 넘긴 영상도 다음 목록에서 확인할 수 있다", async () => {
  await listProjectsAction(100);
  expect(query.range).toHaveBeenCalledWith(100, 200);
  expect(query.delete).not.toHaveBeenCalled();
});

it("직접 삭제하면 본인의 분석 기록과 원본 이미지를 지운다", async () => {
  const response = await DELETE(new Request("http://localhost/"), { params: Promise.resolve({ id }) });
  expect(response.ok).toBe(true);
  expect(query.delete).toHaveBeenCalledOnce();
  expect(query.eq).toHaveBeenLastCalledWith("user_id", "owner");
  expect(query.remove).toHaveBeenCalledWith([old.image_path]);
});

it("직접 삭제하면 지정한 본인 영상 프로젝트만 지운다", async () => {
  expect(await deleteProjectAction(id)).toMatchObject({ success: true });
  expect(query.delete).toHaveBeenCalledOnce();
  expect(query.eq.mock.calls).toEqual([["id", id], ["user_id", "owner"]]);
});
