import { STAGE_LABELS, STAGES, stageRank, type ProjectKind, type Stage } from "@/features/client-progress/contract";
import ad from "../admin.module.css";
import pr from "./projects.module.css";

/** 한국 날짜(월.일) — 스텝퍼 칸에 단계 날짜를 짧게 */
function shortDate(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" }).formatToParts(d);
  return `${p.find((x) => x.type === "month")?.value}.${p.find((x) => x.type === "day")?.value}`;
}

/**
 * 7단계 스텝퍼(AGY 1안). 지난 단계 초록, 지금 단계 자홍 테두리, 남은 단계 흐리게. 진행 종료면 아래 한 줄.
 * stageDates: 단계마다 마지막으로 들어간 때(이력에서 계산)
 */
export function StageStepper({ stage, stageDates = {}, label = "진행 단계" }: { stage: Stage; stageDates?: Partial<Record<Stage, string>>; label?: string }) {
  const now = stageRank(stage);
  return (
    <>
      <ol className={pr.stepper} aria-label={label}>
        {STAGES.map((s, i) => {
          const rank = i + 1;
          const cls = rank === now ? pr.stepNow : stage !== "stopped" && rank < now ? pr.stepDone : pr.step;
          return (
            <li key={s} className={cls} aria-current={rank === now ? "step" : undefined}>
              <b>
                {stage !== "stopped" && rank < now ? "✓ " : `${rank}. `}
                {STAGE_LABELS[s]}
              </b>
              <span>{shortDate(stageDates[s])}</span>
              {rank === now ? <span className={ad.srOnly}> (지금 단계)</span> : null}
            </li>
          );
        })}
      </ol>
      {stage === "stopped" ? (
        <p className={pr.meta}>
          <span className={pr.badgeStopped}>진행 종료</span> 이 프로젝트는 진행하지 않기로 표시되어 있습니다.
        </p>
      ) : null}
    </>
  );
}

/** 단계 배지(목록·카드) */
export function StageBadge({ stage }: { stage: Stage }) {
  const cls = stage === "stopped" ? pr.badgeStopped : stage === "completed" ? pr.badgeOk : pr.badge;
  return <span className={cls}>{stage === "stopped" ? STAGE_LABELS[stage] : `${stageRank(stage)}. ${STAGE_LABELS[stage]}`}</span>;
}

/** 목록 주소(거르기·검색 유지) */
export type ProjectsQuery = { stage?: Stage | null; kind?: ProjectKind | null; inquiry?: string | null; q?: string | null; stale?: boolean };
export function projectsHref(x: ProjectsQuery): string {
  const p = new URLSearchParams();
  if (x.stage) p.set("stage", x.stage);
  if (x.kind) p.set("kind", x.kind);
  if (x.inquiry) p.set("inquiry", x.inquiry);
  if (x.q) p.set("q", x.q);
  if (x.stale) p.set("stale", "1");
  const s = p.toString();
  return s ? `/admin/projects?${s}` : "/admin/projects";
}
