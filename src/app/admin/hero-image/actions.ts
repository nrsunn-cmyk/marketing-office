"use server";

import { revalidatePath } from "next/cache";
import { HERO_IMAGE_MAX_BYTES, HERO_IMAGE_TYPES } from "@/app/_components/nadaum-brand/hero-image";
import { isAdmin } from "@/features/admin/server";
import { createSupabaseServerClient } from "@/server/supabase/server";
import type { FormState } from "../../_components/form-state";

export async function saveHeroImage(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await isAdmin())) return { message: "페이지를 찾을 수 없습니다." };

  const rawRevision = form.get("revision");
  const intent = form.get("intent");
  if (typeof rawRevision !== "string" || !/^\d+$/.test(rawRevision) || Number(rawRevision) > 2147483647 ||
      (intent !== "upload" && intent !== "restore")) {
    return { message: "새로고침한 뒤 다시 시도해 주세요." };
  }

  const args: { p_expected_revision: number; p_mime_type?: string; p_image_base64?: string } = {
    p_expected_revision: Number(rawRevision),
  };
  if (intent === "upload") {
    const file = form.get("image");
    if (!(file instanceof File) || !HERO_IMAGE_TYPES.includes(file.type) || !file.size || file.size > HERO_IMAGE_MAX_BYTES) {
      return { message: "2MB 이하 JPG·PNG·WEBP 이미지 파일을 선택해 주세요." };
    }
    args.p_mime_type = file.type;
    args.p_image_base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  }

  const client = await createSupabaseServerClient();
  const { data, error } = await client.rpc("admin_set_homepage_hero_image", args);
  if (error?.code === "22023") return { message: "이미지 파일 형식을 확인해 주세요." };
  if (error) {
    console.error("[admin_set_homepage_hero_image]", error.code);
    return { message: "저장 결과를 확인할 수 없습니다. 새로고침한 뒤 현재 이미지를 확인해 주세요." };
  }
  if (data !== true) return { message: "다른 곳에서 이미지가 바뀌었습니다. 새로고침한 뒤 다시 시도해 주세요." };

  revalidatePath("/admin/hero-image");
  revalidatePath("/");
  return { ok: true, message: intent === "restore" ? "기본 이미지로 되돌렸습니다." : "홈페이지 대표 이미지를 바꿨습니다." };
}
