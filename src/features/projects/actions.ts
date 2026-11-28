"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { projectDetailsInputSchema } from "@/contracts";
import { parseWon } from "@/domain/quote/parse";
import { fieldErrors, type FormState } from "@/app/_components/form-state";
import { changeProjectStatus, updateProjectDetails } from "./server";

export async function changeProjectStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const id = z.uuid().safeParse(fd.get("id"));
  const revision = z.coerce.number().int().positive().safeParse(fd.get("revision"));
  const to = z.string().min(1).safeParse(fd.get("to"));
  if (!id.success || !revision.success || !to.success) return { message: "잘못된 요청입니다." };
  const r = await changeProjectStatus(id.data, revision.data, to.data);
  if (!r.ok) return { message: r.message };
  refresh();
  return { ok: true, message: "상태를 바꿨습니다." };
}

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "");

/**
 * 프로젝트 정보(제목·예산·납기) 저장(AUDIT-06 D1). 폼 칸: id, revision, title, budget, dueAt.
 * 입력 규칙은 프로젝트 만들기와 같다(projectBase). 빈 예산·납기는 지운다(null).
 */
export async function updateProjectDetailsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const id = z.uuid().safeParse(fd.get("id"));
  const revision = z.coerce.number().int().positive().safeParse(fd.get("revision"));
  if (!id.success || !revision.success) return { message: "잘못된 요청입니다." };
  const budget = parseWon(text(fd, "budget"));
  if (!budget.ok) return { errors: { budgetWon: "예산은 원 단위 숫자로 입력해 주세요." } };
  const parsed = projectDetailsInputSchema.safeParse({
    title: text(fd, "title"),
    budgetWon: budget.value,
    dueAt: text(fd, "dueAt") || null,
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error.issues) };
  const r = await updateProjectDetails(id.data, revision.data, parsed.data);
  if (!r.ok) return { message: r.message };
  refresh();
  return { ok: true, message: "프로젝트 정보를 저장했습니다." };
}
