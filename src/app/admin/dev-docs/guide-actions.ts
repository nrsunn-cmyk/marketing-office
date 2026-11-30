"use server";

import { revalidatePath } from "next/cache";
import { saveDevGuide } from "@/features/dev-docs/server";
import type { FormState } from "../../_components/form-state";

/**
 * DEV-DOCS-GUIDE-EDIT-02 지침 원문 웹 저장(관리자 + 프로젝트 멤버). 계약 함수 saveDevGuide 만 부른다.
 * 폼 칸(Front 계약): path(문서 경로), baseSha(화면이 연 판의 sha256 — DevDoc.sha256), content(고친 원문 전체).
 * - 그사이 원문이 바뀌었으면 CONFLICT 안내(새로 고친 뒤 다시). 같은 내용이면 바꾸지 않고 「바뀐 내용이 없습니다」.
 * - 저장소 파일은 CLI pull(`node scripts/dev-docs-cli.mjs pull`)로만 바뀐다. 그 전까지 DevDoc.syncState = web_ahead.
 */
export async function saveGuideAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await saveDevGuide({ path: String(fd.get("path") ?? ""), baseSha: String(fd.get("baseSha") ?? ""), content: String(fd.get("content") ?? "") });
  if (!r.ok) return r.code === "VALIDATION" ? { errors: { content: r.message } } : { message: r.message };
  revalidatePath("/admin/dev-docs", "layout");
  return { ok: true, message: r.data.changed ? "지침을 저장했습니다. 저장소 파일에는 CLI pull 로 반영됩니다." : "바뀐 내용이 없습니다." };
}
