"use server";

import { listConversionsFor } from "@/features/admin/inquiry-convert";
import { revalidatePath } from "next/cache";
import {
  addAdminSignupAllowlist,
  deleteAdminInquiriesByPhone,
  findAdminInquiriesByPhone,
  removeAdminSignupAllowlist,
  setAdminInquiryIntake,
  type AdminInquiryByPhone,
} from "@/features/admin/batch1";
import type { FormState } from "../_components/form-state";

/**
 * ADMIN-BATCH1-UI-01: 관리자 1차 묶음 화면의 서버 동작. 계약 함수(src/features/admin/batch1.ts)만 부른다.
 * 관리자 판별·열람 기록은 DB 가 한다(비관리자는 NOT_FOUND 문구로 막힌다). 이메일·전화번호는 서버 기록에 남기지 않는다.
 */

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "");

/** 가입 허용 명단 추가 */
export async function addAllowlistAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await addAdminSignupAllowlist({ email: text(fd, "email"), note: text(fd, "note") });
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin");
  const { email, added, signedUp } = r.data;
  if (!added) return { ok: true, message: `${email}은(는) 이미 허용 명단에 있습니다.` };
  return { ok: true, message: signedUp ? `${email}을(를) 추가했습니다. 이미 가입한 계정입니다.` : `${email}을(를) 허용 명단에 추가했습니다. 이제 이 이메일로 가입할 수 있습니다.` };
}

/** 가입 허용 명단에서 빼기. 이미 가입한 계정은 그대로 남는다 */
export async function removeAllowlistAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await removeAdminSignupAllowlist({ email: text(fd, "email") });
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin");
  const { email, signedUp } = r.data;
  return {
    ok: true,
    message: signedUp ? `${email}을(를) 명단에서 뺐습니다. 이미 가입한 계정은 그대로 남습니다.` : `${email}을(를) 명단에서 뺐습니다. 이제 이 이메일로는 가입할 수 없습니다.`,
  };
}

/** 상담 접수 켜기·끄기 + 대체 연락처. expectedRevision 이 다르면 CONFLICT 안내 */
export async function setIntakeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const enabled = text(fd, "enabled");
  if (enabled !== "on" && enabled !== "off") return { errors: { enabled: "접수 켜기·끄기를 골라 주세요." } };
  const r = await setAdminInquiryIntake({
    enabled: enabled === "on",
    pausedMessage: text(fd, "pausedMessage"),
    fallbackPhone: text(fd, "fallbackPhone"),
    fallbackEmail: text(fd, "fallbackEmail"),
    expectedRevision: Number(text(fd, "revision")),
  });
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/settings");
  revalidatePath("/admin/ops");
  return { ok: true, message: enabled === "on" ? "상담 접수를 켰습니다. 홈페이지 상담 폼이 다시 열립니다." : "상담 접수를 껐습니다. 홈페이지에는 안내 문구와 대체 연락처가 보입니다." };
}

/** convertedClient: 업무실 고객으로 옮긴 상담이면 그 고객(ADM-A2 — 상담을 지워도 고객 설명의 연락처는 남는다) */
export type FoundByPhoneRow = AdminInquiryByPhone & { convertedClient?: { id: string; name: string } | null };
export type FindByPhoneResult = { ok: true; rows: FoundByPhoneRow[] } | { ok: false; message: string };
export type DeleteByPhoneResult = { ok: true; refCodes: string[] } | { ok: false; message: string; conflict: boolean };

/** 전화번호로 그 사람의 공개 상담을 모두 찾는다(1단계) */
export async function findByPhoneAction(phone: string): Promise<FindByPhoneResult> {
  const r = await findAdminInquiriesByPhone(String(phone ?? ""));
  if (!r.ok) return { ok: false, message: r.message };
  const conv = await listConversionsFor(r.data.map((x) => x.id));
  const byId = new Map((conv.ok ? conv.data : []).map((c) => [c.inquiryId, { id: c.clientId, name: c.clientName }]));
  return { ok: true, rows: r.data.map((x) => ({ ...x, convertedClient: byId.get(x.id) ?? null })) };
}

/** 화면이 본 id 목록 그대로 한 번에 영구 삭제(2단계). 그사이 목록이 바뀌면 아무것도 지우지 않는다 */
export async function deleteByPhoneAction(input: { phone: string; ids: string[]; reason: string }): Promise<DeleteByPhoneResult> {
  const r = await deleteAdminInquiriesByPhone({ phone: String(input?.phone ?? ""), ids: Array.isArray(input?.ids) ? input.ids : [], reason: String(input?.reason ?? "") });
  if (!r.ok) return { ok: false, message: r.message, conflict: r.code === "CONFLICT" };
  revalidatePath("/admin/inquiries");
  return { ok: true, refCodes: r.data.refCodes };
}
