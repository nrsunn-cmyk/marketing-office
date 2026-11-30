"use server";

import { revalidatePath } from "next/cache";
import { convertInquiry } from "@/features/admin/inquiry-convert";
import type { FormState } from "../../_components/form-state";
import { INQ_COPY } from "./inquiry-copy";

/** ADM-A2 상담 → 업무실 고객·프로젝트로 옮기기(관리자). 계약 함수 convertInquiry 만 부른다 */
export async function convertInquiryAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await convertInquiry({
    inquiryId: String(fd.get("id") ?? ""),
    clientName: String(fd.get("clientName") ?? ""),
    projectTitle: String(fd.get("projectTitle") ?? ""),
  });
  if (!r.ok) return r.code === "VALIDATION" ? { message: r.message } : { message: r.message };
  revalidatePath("/admin/inquiries");
  revalidatePath("/clients");
  revalidatePath("/projects");
  return { ok: true, message: r.data.created ? INQ_COPY.convertDone : INQ_COPY.convertAlready };
}
