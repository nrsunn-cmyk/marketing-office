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
 * 7단계 막대. 지금 단계 앞은 done, 지금은 current, 뒤는 todo. 완료(completed)는 마지막 칸이 current.
 * 진행 종료(stopped)는 모두 todo 로 두고 화면이 따로 「진행 종료」를 보인다. 날짜는 그 단계에 들어간 날(없으면 null).
 */
export function stageSteps(stage: Stage, stageDates: Partial<Record<Stage, string>>): StepView[] {
  const rank = stageRank(stage);
  return STAGES.map((st, i) => {
    const state: StepState = rank === 0 ? "todo" : i + 1 < rank ? "done" : i + 1 === rank ? "current" : "todo";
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
