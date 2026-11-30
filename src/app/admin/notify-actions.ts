"use server";

import { revalidatePath } from "next/cache";
import { dispatchNowAsAdmin, retryNotify, saveNotifySettings, splitList } from "@/features/admin/notify";
import type { FormState } from "../_components/form-state";

/** ADM-A3 새 상담 알림 서버 동작(관리자). 계약 함수(src/features/admin/notify.ts)만 부른다 */
export async function saveNotifySettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const on = (k: string) => fd.get(k) === "on";
  const r = await saveNotifySettings({
    emailEnabled: on("emailEnabled"),
    smsEnabled: on("smsEnabled"),
    kakaoEnabled: on("kakaoEnabled"),
    emailTo: splitList(String(fd.get("emailTo") ?? "")),
    phoneTo: splitList(String(fd.get("phoneTo") ?? "")),
    revision: Number(fd.get("revision")),
  });
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/settings");
  return { ok: true, message: "알림 설정을 저장했습니다. 다음 상담부터 적용됩니다." };
}

export async function retryNotifyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await retryNotify(String(fd.get("id") ?? ""));
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/ops");
  return { ok: true, message: "다시 보낼 알림으로 바꿨습니다. 「지금 보내기」를 누르면 바로 보냅니다." };
}

export async function dispatchNowAction(): Promise<FormState> {
  const r = await dispatchNowAsAdmin();
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/ops");
  const d = r.data;
  if (d.skipped === "no_signing_key") return { message: "상담 서명 키가 없어 알림을 보낼 수 없습니다(운영 상태의 「상담 서명 키」를 먼저 확인해 주세요)." };
  if (d.skipped === "no_channel") return { message: "보낼 수 있는 채널이 없습니다. Resend·솔라피 키를 넣으면 보낼 수 있습니다." };
  if (d.skipped === "db_error") return { message: "알림 대기열을 읽지 못했습니다. 잠시 후 다시 시도해 주세요." };
  return { ok: true, message: d.claimed === 0 ? "보낼 알림이 없습니다." : `알림 ${d.claimed}건 중 ${d.sent}건을 보냈습니다${d.failed ? `(실패 ${d.failed}건)` : ""}.` };
}
