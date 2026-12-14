"use server";

import { revalidatePath } from "next/cache";
import { adminCreateClientInvite, adminRevokeClientInvite, adminUnlinkClientAccount } from "@/features/client-accounts/server";
import type { FormState } from "../../_components/form-state";

/** joinPath: 초대 링크 경로. 이 응답에서만 한 번 받는다(DB 에는 해시만). 기록·주소에 남기지 않는다 */
export type InviteState = FormState & { joinPath?: string };

/** FLOW-D D2 고객 초대 링크 만들기(관리자). 비관리자·없는 상담은 서버 함수가 NOT_FOUND */
export async function createClientInviteAction(_prev: InviteState, fd: FormData): Promise<InviteState> {
  const email = String(fd.get("email") ?? "").trim();
  if (!email) return { message: "초대할 고객 이메일을 입력해 주세요." };
  const r = await adminCreateClientInvite(String(fd.get("id") ?? ""), email);
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/inquiries");
  return { ok: true, joinPath: r.data.joinPath };
}

export async function revokeClientInviteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await adminRevokeClientInvite(String(fd.get("inviteId") ?? ""));
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/inquiries");
  return { ok: true, message: "초대를 취소했습니다." };
}

export async function unlinkClientAccountAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await adminUnlinkClientAccount(String(fd.get("userId") ?? ""), String(fd.get("id") ?? ""));
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/inquiries");
  return { ok: true, message: "고객 계정 연결을 끊었습니다." };
}
