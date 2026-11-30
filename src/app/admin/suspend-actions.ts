"use server";

import { revalidatePath } from "next/cache";
import { resumeAccount, suspendAccount } from "@/features/admin/suspend";
import type { FormState } from "../_components/form-state";

/** ADM-B2 계정 이용 정지·재개(관리자). 계약 함수(src/features/admin/suspend.ts)만 부른다 */
export async function suspendAccountAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await suspendAccount({ email: String(fd.get("email") ?? ""), reason: String(fd.get("reason") ?? "") });
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin");
  return { ok: true, message: "계정 이용을 정지했습니다. 그 계정은 업무실을 쓸 수 없고, 자료는 그대로 보관됩니다." };
}

export async function resumeAccountAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await resumeAccount(String(fd.get("userId") ?? ""));
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin");
  return { ok: true, message: "계정 이용을 다시 허용했습니다." };
}
