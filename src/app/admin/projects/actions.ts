"use server";

import { revalidatePath } from "next/cache";
import {
  adminItemFileUrl,
  beginItemUpload,
  finishItemUpload,
  hideProjectRecord,
  PROGRESS_BUCKET,
  removeItemFile,
  saveProjectItem,
  saveProjectUpdate,
  saveRequestProject,
  setRequestProjectStage,
  unhideProjectRecord,
} from "@/features/admin/request-projects";
import { sendClientNotice } from "@/features/admin/client-notice";
import type { FormState } from "../../_components/form-state";

/** CLIENT-PROGRESS-01 P2 「신청 프로젝트」 관리자 동작. 계약 함수(request-projects.ts)만 부른다 */

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const n = (fd: FormData, k: string) => {
  const v = Number(fd.get(k));
  return Number.isInteger(v) ? v : null;
};

function done(projectId: string, message: string, inquiryId?: string): FormState {
  revalidatePath("/admin/projects");
  if (projectId) revalidatePath(`/admin/projects/${projectId}`);
  if (inquiryId) revalidatePath("/admin/inquiries");
  revalidatePath("/admin/dev-docs");
  return { ok: true, message };
}

export async function setStageAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const id = s(fd, "id");
  const r = await setRequestProjectStage({ id, stage: s(fd, "stage"), note: s(fd, "note"), revision: n(fd, "revision") ?? -1 });
  if (!r.ok) return { message: r.message };
  return done(id, "단계를 바꿨습니다.", r.data.inquiryId);
}

export async function saveProjectAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const id = s(fd, "id") || null;
  const r = await saveRequestProject({ id, inquiryId: s(fd, "inquiryId") || null, kind: s(fd, "kind"), title: s(fd, "title"), revision: n(fd, "revision") });
  if (!r.ok) return { message: r.message };
  return done(r.data.id, id ? "프로젝트를 고쳤습니다." : "프로젝트를 더했습니다.", r.data.inquiryId);
}

export async function saveItemAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const projectId = s(fd, "projectId");
  const itemId = s(fd, "itemId") || null;
  const r = await saveProjectItem({
    projectId,
    itemId,
    kind: s(fd, "kind"),
    title: s(fd, "title"),
    description: s(fd, "description"),
    stage: s(fd, "stage"),
    linkUrl: s(fd, "linkUrl"),
    docStatus: s(fd, "docStatus"),
    clientVisible: fd.get("clientVisible") === "on",
    revision: n(fd, "revision"),
  });
  if (!r.ok) return { message: r.message };
  return done(projectId, itemId ? "자료를 고쳤습니다." : "자료를 등록했습니다.");
}

export async function saveUpdateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const projectId = s(fd, "projectId");
  const updateId = s(fd, "updateId") || null;
  const r = await saveProjectUpdate({
    projectId,
    updateId,
    stage: s(fd, "stage"),
    title: s(fd, "title"),
    body: s(fd, "body"),
    itemIds: fd.getAll("itemIds").map(String),
    clientVisible: fd.get("clientVisible") === "on",
    revision: n(fd, "revision"),
  });
  if (!r.ok) return { message: r.message };
  return done(projectId, updateId ? "기록을 고쳤습니다." : "중간 결과를 등록했습니다.");
}

export async function hideRecordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const projectId = s(fd, "projectId");
  const r = await hideProjectRecord({ type: s(fd, "type"), id: s(fd, "id"), revision: n(fd, "revision") ?? -1 });
  if (!r.ok) return { message: r.message };
  return done(projectId, "숨겼습니다. 고객 화면에서도 보이지 않습니다.");
}

// ─────────────────────────────────────────────
// P5 자료함 파일(관리자). 브라우저: beginUploadAction → uploadUrl 로 PUT(실제 바이트 진행) → finishUploadAction
// ─────────────────────────────────────────────
export type StepResult<T> = { ok: true; data: T } | { ok: false; message: string };

/** 저장소 서명 올리기 주소(supabase-js uploadToSignedUrl 과 같은 경로, 공개 주소만) */
function signedUploadUrl(path: string, token: string): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  if (!base) return null;
  const u = new URL(`${base}/storage/v1/object/upload/sign/${PROGRESS_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`);
  u.searchParams.set("token", token);
  return u.toString();
}

export async function beginUploadAction(input: { itemId: string; fileName: string; mime: string; size: number }): Promise<StepResult<{ uploadId: string; uploadUrl: string; expiresAt: string }>> {
  const r = await beginItemUpload(input);
  if (!r.ok) return { ok: false, message: r.message };
  const uploadUrl = signedUploadUrl(r.data.path, r.data.token);
  if (!uploadUrl) return { ok: false, message: "올리기를 준비하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  return { ok: true, data: { uploadId: r.data.uploadId, uploadUrl, expiresAt: r.data.expiresAt } };
}

export async function finishUploadAction(input: { projectId: string; uploadId: string; sha256: string | null; revision: number }): Promise<StepResult<null>> {
  const r = await finishItemUpload({ uploadId: input.uploadId, sha256: input.sha256, revision: input.revision });
  if (!r.ok) return { ok: false, message: r.message };
  done(input.projectId, "파일을 붙였습니다.");
  return { ok: true, data: null };
}

export async function removeFileAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const projectId = s(fd, "projectId");
  const r = await removeItemFile({ itemId: s(fd, "itemId"), revision: n(fd, "revision") ?? -1 });
  if (!r.ok) return { message: r.message };
  return done(projectId, "파일을 뗐습니다. 고객 화면에서도 사라집니다.");
}

export async function adminFileUrlAction(itemId: string): Promise<StepResult<{ url: string }>> {
  const r = await adminItemFileUrl(itemId);
  return r.ok ? { ok: true, data: r.data } : { ok: false, message: r.message };
}

export async function unhideRecordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const projectId = s(fd, "projectId");
  const r = await unhideProjectRecord({ type: s(fd, "type"), id: s(fd, "id"), revision: n(fd, "revision") ?? -1 });
  if (!r.ok) return { message: r.message };
  return done(projectId, "숨김을 풀었습니다. 고객에게 보이려면 「고객에게 보이기」를 다시 체크해 주세요.");
}

/** FLOW-C3 「고객에게 문자로 알리기」 보내기. 칸: projectId. 미리보기는 화면이 previewClientNotice 로 읽는다 */
export async function sendClientNoticeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const projectId = s(fd, "projectId");
  const r = await sendClientNotice(projectId);
  if (!r.ok) return { message: r.message };
  return done(projectId, r.data.sent ? "고객에게 문자를 보냈습니다." : "문자를 보내는 중입니다. 잠시 후 새로 고쳐 확인해 주세요.");
}
