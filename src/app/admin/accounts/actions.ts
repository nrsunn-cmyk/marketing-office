"use server";

import { revalidatePath } from "next/cache";
import { purgeAccountWorkspace, purgeHiddenItem } from "@/features/admin/purge";
import type { FormState } from "../../_components/form-state";

/** ADM-B2-PURGE-01 영구 삭제 동작(관리자). 계약 함수(src/features/admin/purge.ts)만 부른다 */
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");

export async function purgeAccountAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const userId = s(fd, "userId");
  const r = await purgeAccountWorkspace({
    userId,
    confirmEmail: s(fd, "confirm"),
    reason: s(fd, "reason"),
    fingerprint: s(fd, "fingerprint"),
    exported: fd.get("exported") === "on",
    irreversible: fd.get("irreversible") === "on",
  });
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin");
  revalidatePath(`/admin/accounts/${userId}`);
  const left = r.data.filesQueued - r.data.filesRemoved;
  return {
    ok: true,
    message:
      `업무실 데이터 ${r.data.rows.toLocaleString("ko-KR")}건을 영구 삭제했습니다. 저장소 파일 ${r.data.filesRemoved}개를 지웠습니다` +
      (left > 0 ? `(남은 ${left}개는 다음 정리 때 지웁니다)` : "") +
      ". 마지막으로 운영 담당이 계정 익명화 스크립트를 실행하면 끝납니다.",
  };
}

export async function purgeHiddenItemAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const projectId = s(fd, "projectId");
  const r = await purgeHiddenItem({ itemId: s(fd, "itemId"), confirm: s(fd, "confirm"), reason: s(fd, "reason") });
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/projects");
  if (projectId) revalidatePath(`/admin/projects/${projectId}`);
  return { ok: true, message: r.data.fileQueued ? "자료와 저장소 원본 파일을 영구 삭제했습니다." : "자료를 영구 삭제했습니다." };
}
