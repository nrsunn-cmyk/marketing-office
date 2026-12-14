"use server";

import { revalidatePath, updateTag } from "next/cache";
import { BUSINESS_INFO_TAG, saveBusinessInfo } from "@/features/business-info/server";
import type { FormState } from "../_components/form-state";

/** BUSINESS-INFO-ADMIN-01 공개 사업자 정보 저장(관리자). 검증은 DB 가 하고 VALIDATION 문구를 그대로 보여 준다 */
export async function saveBusinessInfoAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const t = (k: string) => String(fd.get(k) ?? "").trim();
  const published = fd.get("published") === "on";
  const r = await saveBusinessInfo({
    companyName: t("companyName"),
    ceoName: t("ceoName"),
    businessNumber: t("businessNumber"),
    address: t("address"),
    phone: t("phone"),
    email: t("email"),
    published,
    revision: Number(fd.get("revision")),
  });
  if (!r.ok) return { message: r.message };
  updateTag(BUSINESS_INFO_TAG);
  revalidatePath("/admin/settings");
  return { ok: true, message: published ? "저장했습니다. 공개 홈·작업물·진행 조회·처리방침 바닥글에 바로 보입니다." : "저장했습니다. 공개를 켜기 전까지 바닥글에는 보이지 않습니다." };
}
