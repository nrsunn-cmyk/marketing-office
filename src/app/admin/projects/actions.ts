"use server";

import { revalidatePath } from "next/cache";
import { hideProjectRecord, saveProjectItem, saveProjectUpdate, saveRequestProject, setRequestProjectStage } from "@/features/admin/request-projects";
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
