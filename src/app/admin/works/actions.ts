"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { isCaseCategory, SCOPE_KEYS, type CaseScope } from "@/features/showcase/contract";
import { adminPublishCase, adminRequestConsent, adminSaveCase, adminWithdrawCase, adminWithdrawConsent } from "@/features/showcase/server";
import { isAdmin } from "@/features/admin/server";
import { createSupabaseServerClient } from "@/server/supabase/server";
import type { FormState } from "../../_components/form-state";
import { PUBLIC_CASES_TAG } from "../../_components/nadaum-brand/works-data";

/** FLOW-B-FE-01 관리자 「③ 결과물 공개」 동작. 계약 함수(src/features/showcase/server.ts)만 부르고, 입력 확인은 DB 가 다시 한다 */

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const orNull = (v: string) => (v ? v : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function done(message: string): FormState {
  revalidatePath("/admin/works");
  updateTag(PUBLIC_CASES_TAG); // 공개 화면(홈 레일·/works)도 바로
  return { ok: true, message };
}

export async function saveCaseAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const id = orNull(s(fd, "id"));
  const category = s(fd, "category");
  if (!isCaseCategory(category)) return { message: "분야를 골라 주세요." };
  const keys = fd.getAll("gallery_key").map(String);
  const alts = fd.getAll("gallery_alt").map((v) => String(v).trim());
  const r = await adminSaveCase(id, id ? Number(s(fd, "revision")) : null, {
    slug: s(fd, "slug"),
    projectId: orNull(s(fd, "project_id")),
    category,
    title: s(fd, "title"),
    tagline: s(fd, "tagline"),
    summary: s(fd, "summary"),
    industry: orNull(s(fd, "industry")),
    period: orNull(s(fd, "period")),
    deliverables: s(fd, "deliverables").split("\n").map((v) => v.trim()).filter(Boolean),
    liveUrl: orNull(s(fd, "live_url")),
    presetServices: fd.getAll("preset_services").map(String),
    presetOther: orNull(s(fd, "preset_other")),
    coverKey: orNull(s(fd, "cover_key")),
    coverAlt: orNull(s(fd, "cover_alt")),
    gallery: keys.map((key, i) => ({ key, alt: alts[i] ?? "" })),
  });
  if (!r.ok) return { message: r.message };
  if (!id) {
    revalidatePath("/admin/works");
    redirect(`/admin/works?id=${r.data.id}`);
  }
  return done("저장했습니다. 내용이 바뀌어 공개하려면 동의를 다시 받아야 합니다.");
}

const scopeFrom = (fd: FormData): CaseScope => Object.fromEntries(SCOPE_KEYS.map((k) => [k, fd.get(k) === "on"])) as CaseScope;

export async function requestConsentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await adminRequestConsent(s(fd, "id"), scopeFrom(fd));
  if (!r.ok) return { message: r.message };
  return done("고객에게 공개 동의 요청을 걸었습니다. 고객이 진행 조회 화면에서 확인합니다.");
}

export async function publishCaseAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await adminPublishCase(s(fd, "id"), Number(s(fd, "revision")));
  if (!r.ok) return { message: r.message };
  return done("공개했습니다. 홈 작업물과 /works 에 바로 나옵니다.");
}

export async function withdrawCaseAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await adminWithdrawCase(s(fd, "id"), orNull(s(fd, "note")));
  if (!r.ok) return { message: r.message };
  return done("내렸습니다. 공개 화면에서 바로 빠지고 공개 사진을 지웠습니다.");
}

export async function withdrawConsentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await adminWithdrawConsent(s(fd, "consent_id"), orNull(s(fd, "note")));
  if (!r.ok) return { message: r.message };
  return done(r.data.takenDown ? "동의를 철회해 사례를 내렸습니다." : "동의를 철회했습니다.");
}

const IMAGE_TYPES: Record<string, string> = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };
export type UploadResult = { ok: true; key: string } | { ok: false; message: string };

/**
 * 사진 한 장 올리기(공개 버킷 public-cases/<사례 id>/<무작위>.<확장자>, 5MB·webp/jpeg/png).
 * 화면이 먼저 캔버스로 다시 저장해 EXIF(촬영 위치 등)를 지운 파일을 보낸다. 저장소 정책이 관리자·있는 사례 폴더만 받는다.
 * 올린 사진은 '저장'을 눌러야 사례에 붙고, 붙지 않은 사진은 1시간 뒤 관리자 목록을 열 때 지워진다.
 */
export async function uploadCaseImageAction(caseId: string, fd: FormData): Promise<UploadResult> {
  if (!(await isAdmin())) return { ok: false, message: "페이지를 찾을 수 없습니다." };
  const file = fd.get("file");
  if (typeof caseId !== "string" || !UUID.test(caseId)) return { ok: false, message: "사례를 먼저 저장해 주세요." };
  if (!(file instanceof File) || !IMAGE_TYPES[file.type]) return { ok: false, message: "webp·jpg·png 사진만 올릴 수 있습니다." };
  if (file.size > 5 * 1024 * 1024) return { ok: false, message: "사진은 5MB까지 올릴 수 있습니다." };
  const key = `${caseId.toLowerCase()}/${randomUUID().replaceAll("-", "")}.${IMAGE_TYPES[file.type]}`;
  const sb = await createSupabaseServerClient();
  const { error } = await sb.storage.from("public-cases").upload(key, file, { contentType: file.type, upsert: false });
  if (error) {
    console.error("[uploadCaseImageAction]", error.message.slice(0, 80));
    return { ok: false, message: "사진을 올리지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  return { ok: true, key };
}
