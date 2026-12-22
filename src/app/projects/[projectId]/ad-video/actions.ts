"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/server/auth/session";
import type { Json } from "@/server/supabase/database.types";
import { adVideoDatabase } from "./database";
import { stages } from "./model";

export async function createVideo(projectId: string, _: string, form: FormData): Promise<string> {
  await requireWorkspace();
  const title = z.string().trim().min(1).max(200).safeParse(form.get("title"));
  if (!title.success || !z.uuid().safeParse(projectId).success) return "제목을 1~200자로 입력해 주세요.";
  const db = await adVideoDatabase();
  const { data, error } = await db.rpc("create_ad_video_project", { p_project_id: projectId, p_title: title.data });
  if (error || !data) return "광고 영상을 만들 수 없습니다. 프로젝트와 저장소 상태를 확인해 주세요.";
  redirect(`/projects/${projectId}/ad-video?video=${data}`);
}

export async function updateStage(
  projectId: string, videoId: string, stage: number, base: number, versionId: string | null,
  _: string, form: FormData,
): Promise<string> {
  await requireWorkspace();
  const step = stages[stage];
  if (!step || !z.uuid().safeParse(videoId).success) return "단계를 다시 선택해 주세요.";
  const db = await adVideoDatabase();
  const operation = form.get("operation");
  let result;
  if (operation === "approve" || operation === "changes") {
    if (!versionId) return "먼저 작업판을 저장해 주세요.";
    const checklist = Object.fromEntries(Object.keys(step.checks).map(key => [key, form.get(key) === "on"]));
    result = await db.rpc("review_ad_video_stage", {
      p_version_id: versionId, p_decision: operation === "approve" ? "approved" : "changes_requested", p_checklist: checklist,
    });
  } else if (operation === "skip" && (stage === 0 || stage === 2)) {
    const reason = z.string().trim().min(1).max(300).safeParse(form.get("reason"));
    if (!reason.success) return "생략하는 이유를 1~300자로 입력해 주세요.";
    result = await db.rpc("skip_ad_video_stage", { p_ad_video_id: videoId, p_stage: stage, p_reason: reason.data, p_base_version_no: base });
  } else if (operation === "draft" || operation === "proposal" || operation === "imported") {
    const notes = z.string().max(8000).safeParse(form.get("notes"));
    if (!notes.success) return "작업 내용은 8,000자까지 저장할 수 있습니다.";
    let payload: Json = { notes: notes.data };
    if (stage === 0 || stage === 2) {
      const files = z.array(z.uuid()).max(30).safeParse(form.getAll("reference"));
      if (!files.success) return "자료 파일은 30개까지 선택할 수 있습니다.";
      payload.references = files.data.map(asset_id => ({ asset_id }));
    }
    if (stage === 1 || stage === 3 || stage === 4) {
      const inputs = form.getAll("scene");
      const parsed = z.array(z.coerce.number().int().min(1).max(999)).min(1).max(30).safeParse(inputs);
      if (!parsed.success || new Set(parsed.data).size !== inputs.length) return "서로 다른 씬 번호를 1~30개 입력해 주세요.";
      const scenes = parsed.data.map(scene_no => {
        const asset = form.get(`asset-${scene_no}`);
        const prompt = String(form.get(`prompt-${scene_no}`) ?? "").trim();
        return {
          scene_no,
          items: [
            ...(asset ? [{ type: "uploaded", asset_id: String(asset) }] : []),
            ...(prompt ? [{ type: "prompt", prompt }] : []),
          ],
        };
      });
      payload = { notes: notes.data, scenes };
    }
    if (stage === 5 && form.get("pptx")) payload.pptx_asset_id = String(form.get("pptx"));
    result = await db.rpc("save_ad_video_stage", {
      p_ad_video_id: videoId, p_stage: stage, p_kind: operation, p_payload: payload, p_base_version_no: base,
    });
  } else return "실행할 작업을 선택해 주세요.";
  if (result.error) {
    const known = /^(VALIDATION|STALE_VERSION|PREVIOUS_STAGE_OPEN|LIMIT_REACHED|ASSET_NOT_ALLOWED): (.+)$/u.exec(result.error.message);
    return known?.[2] ?? "작업을 저장하지 못했습니다. 화면을 새로 불러온 뒤 다시 시도해 주세요.";
  }
  revalidatePath(`/projects/${projectId}/ad-video`);
  return "변경 사항을 저장했습니다.";
}
