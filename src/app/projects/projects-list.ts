/** 프로젝트 목록 나누기와 문구(UX-SCENARIO-AUDIT-06 D3, AGY 확정 msg_ef5e1d8e8e87) */
export const PROJECTS_COPY = {
  archivedSummary: (n: number) => `보관된 프로젝트 (${n})`,
  archivedListLabel: "보관된 프로젝트 목록",
  /** 진행 중 0건·보관만 있을 때(AGY msg_fb0e6e5470a2) */
  onlyArchived: "진행 중인 프로젝트가 없습니다. 새 프로젝트를 만들거나 아래에서 보관된 프로젝트를 확인하세요.",
} as const;

/** 보관(archived)과 나머지로 나눈다. 각 묶음 안의 순서(만든 순서 최신 먼저)는 그대로 둔다 */
export function splitArchived<T extends { status: string }>(projects: readonly T[]): { open: T[]; archived: T[] } {
  const open: T[] = [];
  const archived: T[] = [];
  for (const p of projects) (p.status === "archived" ? archived : open).push(p);
  return { open, archived };
}
