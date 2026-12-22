import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const stub = vi.hoisted(() => ({ getProject: vi.fn(), from: vi.fn(), assets: vi.fn(), download: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/features/projects/server", () => ({ getProject: stub.getProject }));
vi.mock("@/features/assets/server", () => ({ ASSET_BUCKET: "source-assets" }));
vi.mock("../database", () => ({ adVideoDatabase: async () => ({ from: stub.from }) }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ from: stub.assets, storage: { from: () => ({ download: stub.download }) } }),
}));

const projectId = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
const videoId = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002";
const assetId = "aaaaaaaa-bbbb-4ccc-8ddd-000000000003";
const text = (value: string) => ({ origin: "user", text: value, original: value });
const manifest = {
  meta: { client: text("고객"), project: text("로사장"), date: text("2026-12-19") },
  brand: { primary: "#000000", accent: "#FFFFFF", scene_fit: "cover" },
  brief: { background: [text("배경")], objectives: [text("목표")], target: [text("대상")], key_points: [text("기준")] },
  concepts: [{
    id: "A", title_en: text("Concept A"), plannedSceneNos: [1],
    images: [{ assetId, versionNo: 1, sceneNo: 1, confirmation: { confirmedBy: projectId, confirmedAt: "2026-12-19T10:00:00+09:00" } }],
    captions: [{ sceneNo: 1, title: text("씬 1"), caption: text("캡션") }],
    project_brief: { key_points: [{ title: text("포인트"), body: text("본문") }] },
    key_concepts: [{ name: text("이름"), body: text("본문") }],
  }],
};

const progress = vi.fn();
const asset = vi.fn();
const chain = (end: object) => ({ ...end, eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis() });
const send = (mode: string, body: unknown = manifest) => POST(new Request(
  `http://localhost/projects/${projectId}/ad-video/pptx?video=${videoId}&mode=${mode}`,
  { method: "POST", body: JSON.stringify(body) },
), { params: Promise.resolve({ projectId }) });

beforeEach(async () => {
  vi.clearAllMocks();
  stub.getProject.mockResolvedValue({ id: projectId });
  progress.mockResolvedValue({ data: Array.from({ length: 5 }, (_, stage) => ({ stage, state: "approved" })) });
  stub.from.mockImplementation(table => table === "ad_video_projects"
    ? chain({ maybeSingle: async () => ({ data: { title: "로사장" } }) })
    : chain({ lt: progress }));
  const png = await sharp({ create: { width: 800, height: 600, channels: 3, background: "white" } }).png().toBuffer();
  asset.mockResolvedValue({ data: { object_key: "asset.png", file_name: "asset.png", mime: "image/png", bytes: png.byteLength } });
  stub.assets.mockReturnValue(chain({ maybeSingle: asset }));
  stub.download.mockResolvedValue({ data: new Blob([Uint8Array.from(png)]) });
});

describe("광고 영상 제안서", () => {
  it("앞 단계가 끝나지 않으면 파일을 읽지 않는다", async () => {
    progress.mockResolvedValueOnce({ data: [] });
    expect((await send("preview")).status).toBe(409);
    expect(stub.download).not.toHaveBeenCalled();
  });

  it("프로젝트에 없는 이미지는 내려받지 않는다", async () => {
    asset.mockResolvedValueOnce({ data: null });
    expect((await send("preview")).status).toBe(422);
    expect(stub.download).not.toHaveBeenCalled();
  });

  it("사진 잘림을 안내하고 실제 PPTX 압축 패키지를 만든다", async () => {
    const preview = await send("preview");
    const report = await preview.json();
    expect(preview.status).toBe(200);
    expect(report.slideCount).toBeGreaterThan(5);
    expect(report.details).toContain("사진이 칸을 채우면서 가장자리가 잘릴 수 있습니다.");
    const download = await send("download");
    expect(download.status).toBe(200);
    const bytes = Buffer.from(await download.arrayBuffer());
    expect(bytes.readUInt32LE()).toBe(0x04034b50);
    expect(bytes.includes(Buffer.from("ppt/presentation.xml"))).toBe(true);
    expect(bytes.includes(Buffer.from("[Content_Types].xml"))).toBe(true);
  });
});
