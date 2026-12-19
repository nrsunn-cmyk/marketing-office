import { z } from "zod";
import { ASSET_BUCKET } from "@/features/assets/server";
import { getProject } from "@/features/projects/server";
import { collectStoryboardImages } from "@/features/agency-video/storyboard-images";
import { validateStoryboardManifest } from "@/features/agency-video/storyboard-manifest";
import { buildStoryboardSlides } from "@/features/agency-video/storyboard-slides";
import { layoutStoryboardSlide, storyboardBackgrounds, storyboardTheme, type LayoutWarning } from "@/server/export/storyboard-layout";
import { buildStoryboardMedia } from "@/server/export/storyboard-media";
import { buildStoryboardPptx } from "@/server/export/storyboard-pptx";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { adVideoDatabase } from "../database";
import { isComplete } from "../model";

export const runtime = "nodejs";

const manifestLimit = 256 * 1024;
const imageLimit = 24 * 1024 * 1024;
const json = (value: object, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request, { params }: RouteContext<"/projects/[projectId]/ad-video/pptx">) {
  const { projectId } = await params;
  const query = new URL(request.url).searchParams;
  const videoId = query.get("video");
  if (!z.uuid().safeParse(projectId).success || !videoId || !z.uuid().safeParse(videoId).success || !await getProject(projectId)) {
    return json({ error: "광고 영상을 찾을 수 없습니다." }, 404);
  }
  const db = await adVideoDatabase();
  const [video, progress] = await Promise.all([
    db.from("ad_video_projects").select("title").eq("project_id", projectId).eq("id", videoId).eq("status", "active").maybeSingle(),
    db.from("ad_video_progress").select("stage,state").eq("ad_video_id", videoId).lt("stage", 5),
  ]);
  if (!video.data || video.error) return json({ error: "광고 영상을 찾을 수 없습니다." }, 404);
  if (progress.error || progress.data.length !== 5 || !progress.data.every(row => isComplete(row.state))) {
    return json({ error: "0~4단계의 승인과 생략 기록을 확인해 주세요." }, 409);
  }
  const reader = request.body?.getReader();
  if (!reader) return json({ error: "제안서 설정 파일을 선택해 주세요." }, 400);
  let raw: unknown;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let source = "";
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > manifestLimit) {
        await reader.cancel();
        return json({ error: "설정 파일은 256KB까지 사용할 수 있습니다." }, 413);
      }
      source += decoder.decode(value, { stream: true });
    }
    raw = JSON.parse(source + decoder.decode());
  } catch {
    return json({ error: "UTF-8 JSON 형식의 제안서 설정 파일을 선택해 주세요." }, 400);
  }
  const result = validateStoryboardManifest(raw);
  if (!result.ok || !result.manifest) {
    return json({ error: "제안서 설정을 확인해 주세요.", details: result.errors.map(issue => `${issue.where} · ${issue.message}`) }, 422);
  }
  const deck = buildStoryboardSlides(result);
  const backgrounds = storyboardBackgrounds(deck);
  const storage = await createSupabaseServerClient();
  let sourceBytes = 0;
  const images = await collectStoryboardImages(deck, async ref => {
    // 자료실 파일은 교체할 때 새 ID를 부여하므로 ID 자체가 한 판을 가리킨다.
    if (ref.versionNo !== 1) throw new Error("자료실 파일의 판 번호는 1이어야 합니다.");
    const { data, error } = await storage.from("source_assets").select("object_key,file_name,bytes,mime")
      .eq("id", ref.assetId).eq("project_id", projectId).eq("upload_status", "stored").is("deleted_at", null).maybeSingle();
    if (error || !data?.object_key || !data.file_name || !data.bytes || !data.mime?.startsWith("image/")) throw new Error("프로젝트 이미지가 없습니다.");
    sourceBytes += data.bytes;
    if (sourceBytes > imageLimit) throw new Error("이미지 용량이 24MB를 넘습니다.");
    const file = await storage.storage.from(ASSET_BUCKET).download(data.object_key);
    if (file.error || file.data.size !== data.bytes) throw new Error("이미지를 읽지 못했습니다.");
    return { fileName: data.file_name, bytes: new Uint8Array(await file.data.arrayBuffer()) };
  }, { maxTotalBytes: imageLimit, backgrounds });
  if (!images.ok) return json({ error: images.message }, 422);
  const media = buildStoryboardMedia({ deck, images, backgrounds });
  const theme = storyboardTheme(result.manifest);
  const warnings: LayoutWarning[] = [];
  const slides = deck.slides.map((slide, index) => layoutStoryboardSlide(slide, index, theme, media.slides[index], warnings));
  if (query.get("mode") !== "download") {
    return json({
      slideCount: slides.length,
      details: [
        ...deck.warnings.map(issue => `${issue.where} · ${issue.message}`),
        ...[...images.warnings, ...warnings].map(issue => `${issue.slide}장 · ${issue.message}`),
        ...(result.manifest.brand.sceneFit === "cover" ? ["사진이 칸을 채우면서 가장자리가 잘릴 수 있습니다."] : []),
      ],
    });
  }
  const file = buildStoryboardPptx({ title: video.data.title, exportedAt: new Date(), media, slides });
  return new Response(Uint8Array.from(file).buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "Content-Disposition": 'attachment; filename="ad-video.pptx"',
      "Cache-Control": "no-store",
    },
  });
}
