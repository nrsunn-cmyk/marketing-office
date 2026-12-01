import { PHONE_LAST4_RE, REF_CODE_RE, STAGES, STAGE_LABELS, stageRank, type MainStage, type Stage } from "@/features/client-progress/contract";

/**
 * 고객 진행 조회(/progress, CLIENT-PROGRESS-FRONT-01) 화면 계산. 브라우저에서도 쓰는 순수 함수만 둔다.
 * 최종 확인은 서버(features/client-progress/server.ts lookupProgress)가 다시 한다. 여기 검사는 편의다.
 */

/** 접수번호: 앞뒤 공백을 지우고 대문자로. 전화 뒤 4자리: 숫자만(서버 normalizeLookupInput 과 같은 규칙) */
export function cleanLookupInput(refCode: string, last4: string): { refCode: string; last4: string; errors: { ref?: true; last4?: true } } {
  const r = refCode.trim().toUpperCase();
  const l = last4.replace(/\D/g, "");
  const errors: { ref?: true; last4?: true } = {};
  if (!REF_CODE_RE.test(r)) errors.ref = true;
  if (!PHONE_LAST4_RE.test(l)) errors.last4 = true;
  return { refCode: r, last4: l, errors };
}

/** 주소의 ?ref= 값. 접수번호 모양일 때만 돌려준다(다른 글자는 입력칸에 넣지 않음) */
export function refFromSearch(search: string): string {
  const v = new URLSearchParams(search).get("ref")?.trim().toUpperCase() ?? "";
  return REF_CODE_RE.test(v) ? v : "";
}

export type StepState = "done" | "current" | "todo";
export interface StepView {
  stage: MainStage;
  label: string;
  state: StepState;
  date: string | null;
}

/**
 * 7단계 스텝퍼. 지금 단계 앞은 done, 지금은 current, 뒤는 todo.
 * 완료(completed)는 일곱 칸 모두 done(1안 시안: 완료 카드는 전부 초록). 진행 종료(stopped)는 모두 todo
 * (화면은 스텝퍼 대신 이력 한 줄을 보인다). 날짜는 그 단계에 들어간 날(없으면 null).
 */
export function stageSteps(stage: Stage, stageDates: Partial<Record<Stage, string>>): StepView[] {
  const rank = stageRank(stage);
  return STAGES.map((st, i) => {
    const state: StepState =
      rank === 0 ? "todo" : stage === "completed" || i + 1 < rank ? "done" : i + 1 === rank ? "current" : "todo";
    return { stage: st, label: STAGE_LABELS[st], state, date: kstDate(stageDates[st]) };
  });
}

/** ISO 시각 → 한국 날짜 「2026-12-01」. 잘못된 값·없음은 null */
export function kstDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
  return parts;
}

/** 자료 링크는 http·https 만 연다(그 밖의 주소는 글자로만 보인다) */
export function safeLink(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * 카드 순서(AGY msg_99c9e499fdd0, Design/client-progress-20261201/README.md 4절):
 * 진행 중(①~⑥) → ⑦ 완료 → 진행 종료. 같은 묶음 안에서는 서버가 준 순서(sort_order: 신청 폼의 서비스 항목 순서, 고객이 누른 순서 아님)를 그대로 둔다.
 */
export function orderProjects<T extends { stage: Stage }>(projects: readonly T[]): T[] {
  const group = (s: Stage) => (s === "stopped" ? 2 : s === "completed" ? 1 : 0);
  return projects.map((p, i) => ({ p, i })).sort((a, b) => group(a.p.stage) - group(b.p.stage) || a.i - b.i).map((x) => x.p);
}

/** ①~⑦ 원 숫자(1안 단계 칩·이력 줄) */
export const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦"] as const;

/** 카드 머리 단계 칩: 진행 중 「⑤ 작업 중 (5/7)」, 완료 「⑦ 완료」, 진행 종료 「진행 종료」 */
export function stageChip(stage: Stage): { tone: "active" | "done" | "stopped"; label: string } {
  if (stage === "stopped") return { tone: "stopped", label: STAGE_LABELS.stopped };
  const rank = stageRank(stage);
  if (stage === "completed") return { tone: "done", label: `${CIRCLED[6]} ${STAGE_LABELS.completed}` };
  return { tone: "active", label: `${CIRCLED[rank - 1]} ${STAGE_LABELS[stage]} (${rank}/7)` };
}

/** 신청 요약 바 건수: 전체·진행 중(①~⑥)·완료·진행 종료 */
export function countProjects(projects: readonly { stage: Stage }[]): { total: number; active: number; completed: number; stopped: number } {
  let completed = 0;
  let stopped = 0;
  for (const p of projects) {
    if (p.stage === "completed") completed += 1;
    else if (p.stage === "stopped") stopped += 1;
  }
  return { total: projects.length, active: projects.length - completed - stopped, completed, stopped };
}

/** ISO 시각 → 한국 날짜 짧게 「12.01」. 잘못된 값·없음은 null */
export function kstShort(iso: string | null | undefined): string | null {
  const d = kstDate(iso);
  return d ? d.slice(5).replace("-", ".") : null;
}

/**
 * 진행 종료 카드의 이력 한 줄(1안): 날짜가 있는 단계를 순서대로 「① 신청 접수 12.01 → ② 상담 중 12.02 → 진행 종료 12.03」.
 * 날짜가 하나도 없으면 「진행 종료」만.
 */
export function stoppedTrail(stageDates: Partial<Record<Stage, string>>): string {
  const parts: string[] = [];
  STAGES.forEach((st, i) => {
    const d = kstShort(stageDates[st]);
    if (d) parts.push(`${CIRCLED[i]} ${STAGE_LABELS[st]} ${d}`);
  });
  const end = kstShort(stageDates.stopped);
  parts.push(end ? `${STAGE_LABELS.stopped} ${end}` : STAGE_LABELS.stopped);
  return parts.join(" → ");
}
