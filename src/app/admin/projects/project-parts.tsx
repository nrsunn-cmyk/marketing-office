import { STAGE_LABELS, STAGES, stageRank, type Stage } from "@/features/client-progress/contract";
import ad from "../admin.module.css";
import pr from "./projects.module.css";

/** 7단계 진행 막대. 지난 단계(완료 색)·지금 단계(강조)·남은 단계. 진행 종료면 막대 아래에 표시 */
export function StageBar({ stage, label = "진행 단계" }: { stage: Stage; label?: string }) {
  const now = stageRank(stage);
  return (
    <>
      <ol className={pr.stageBar} aria-label={label}>
        {STAGES.map((s, i) => {
          const rank = i + 1;
          const cls = stage !== "stopped" && rank < now ? pr.stageDone : rank === now ? pr.stageNow : "";
          return (
            <li key={s} className={cls} aria-current={rank === now ? "step" : undefined}>
              {STAGE_LABELS[s]}
              {rank === now ? <span className={ad.srOnly}> (지금 단계)</span> : null}
            </li>
          );
        })}
      </ol>
      {stage === "stopped" ? <p className={pr.stageStopped}>이 프로젝트는 진행 종료로 표시되어 있습니다.</p> : null}
    </>
  );
}
