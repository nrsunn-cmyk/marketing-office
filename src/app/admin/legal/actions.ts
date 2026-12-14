"use server";

import { revalidatePath, updateTag } from "next/cache";
import { isLegalKind, LEGAL_TAG, publishLegalDoc, saveLegalDraft } from "@/features/legal/server";
import type { FormState } from "../../_components/form-state";

/** LEGAL-ADMIN-01 문안 저장·게시. 관리자 확인·판 확인·빈칸 확인은 DB 가 한다 */
const text = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const BAD: FormState = { message: "문서를 찾을 수 없습니다. 화면을 새로 고쳐 주세요." };

/** 칸: kind, revision, title, body */
export async function saveLegalDraftAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const kind = text(fd, "kind");
  if (!isLegalKind(kind)) return BAD;
  const r = await saveLegalDraft(kind, text(fd, "title"), text(fd, "body"), Number(text(fd, "revision")));
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/legal");
  return { ok: true, message: "초안을 저장했습니다. 아직 공개되지 않았습니다." };
}

/** 칸: kind, revision, effectiveOn(YYYY-MM-DD, 비우면 지금), confirm(on) */
export async function publishLegalDocAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const kind = text(fd, "kind");
  if (!isLegalKind(kind)) return BAD;
  if (text(fd, "confirm") !== "on") return { errors: { confirm: "게시할 내용을 확인하고 체크해 주세요." } };
  const on = text(fd, "effectiveOn");
  const at = on ? new Date(`${on}T00:00:00+09:00`) : null;
  if (at && (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(at.getTime()))) return { errors: { effectiveOn: "시행일을 다시 골라 주세요." } };
  // 오늘(한국 시각) 자정은 이미 지났으므로 DB 가 「지금부터」로 본다. 어제 이전은 잘못 고른 것이라 막는다
  if (at && at.getTime() < Date.now() - 86_400_000) return { errors: { effectiveOn: "지난 날짜는 고를 수 없습니다." } };
  const r = await publishLegalDoc(kind, Number(text(fd, "revision")), at?.toISOString() ?? null);
  if (!r.ok) return { message: r.message };
  updateTag(LEGAL_TAG);
  revalidatePath("/admin/legal");
  return { ok: true, message: `게시했습니다(${r.data}).` };
}
