import type { RequestProject } from "@/features/admin/request-projects";
import { STAGE_LABELS } from "@/features/client-progress/contract";
import type { ProjectOption } from "./case-editor";
import type { AdminCase } from "@/features/showcase/server";
import type { CaseStatus } from "@/features/showcase/contract";

/** 목록 상태 필터: 동의 대기 = 초안 중 열린 동의 요청이 있거나 유효 동의가 없는 것(목록 칸만으로는 열린 요청을 몰라 '초안·동의 없음'으로 본다) */
export const FILTERS = [
  { key: "all", label: "전체" },
  { key: "draft", label: "초안" },
  { key: "waiting", label: "동의 대기" },
  { key: "published", label: "공개 중" },
  { key: "withdrawn", label: "철회됨" },
] as const;
export type FilterKey = (typeof FILTERS)[number]["key"];
export const STATUS_LABEL: Record<CaseStatus, string> = { draft: "초안", published: "공개 중", withdrawn: "철회됨" };

export function matchFilter(c: Pick<AdminCase, "status" | "hasValidConsent">, f: FilterKey): boolean {
  if (f === "all") return true;
  if (f === "waiting") return c.status === "draft" && !c.hasValidConsent;
  return c.status === f;
}

/** 의뢰 고르기 칸: 진행 종료(stopped)는 빼고, 완료 → 검수 → 작업 중 … 순(완성 사례가 먼저) */
export function projectOptions(items: readonly RequestProject[]): ProjectOption[] {
  const rank = (s: RequestProject["stage"]) => ["completed", "review", "in_progress", "contracted", "quoted", "consulting", "received"].indexOf(s);
  return items
    .filter((p) => p.stage !== "stopped")
    .sort((a, b) => rank(a.stage) - rank(b.stage))
    .map((p) => ({ id: p.id, label: `${p.refCode} · ${p.companyName} · ${p.title} (${STAGE_LABELS[p.stage]})` }));
}
