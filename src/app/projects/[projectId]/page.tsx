import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { MACHINES, type ProjectStatus } from "@/domain/state";
import { randomUUID } from "node:crypto";
import {
  PROJECT_KIND_LABELS,
  PROJECT_STATUS_LABELS,
  TASK_STATUS_LABELS,
  TASK_TYPE_LABELS,
} from "@/domain/state/labels";
import { formatWon } from "@/domain/quote/parse";
import { changeProjectStatusAction, updateProjectDetailsAction } from "@/features/projects/actions";
import { createTaskAction } from "@/features/tasks/actions";
import { listTasks } from "@/features/tasks/server";
import { getProject } from "@/features/projects/server";
import { requireWorkspace } from "@/server/auth/session";
import { formatShortDateIn } from "../../_components/format-time";
import { listResearchSources } from "@/features/research-sources/server";
import { getExecutionBoard } from "@/features/execution/server";
import { getProjectProductionCounts, type ProjectProductionCounts } from "@/features/production-overview/server";
import { ProductionEntryCard } from "../../_components/production-overview";
import { ActionForm } from "../../_components/action-form";
import { AppNav } from "../../_components/app-nav";
import { AssetsPanel } from "../../_components/assets-panel";
import { MobileActionSheet } from "../../_components/mobile-action-sheet";
import styles from "../../ui.module.css";
import { ExecutionEntryCard, ProjectJumpBar } from "./execution/execution-entry";
import { executionCounts } from "./execution/execution-model";
import { TaskTypeSelect } from "./task-type-select";
import { taskRowLabel } from "./task-row-label";
import { budgetInputValue, PROJECT_EDIT_COPY } from "./project-edit-copy";

export const metadata: Metadata = { title: "프로젝트 · 마케팅 업무실" };

export default function ProjectPage({ params }: PageProps<"/projects/[projectId]">) {
  return (
    <>
      <AppNav />
      <main className={`${styles.page} ${styles.wide} ${styles.touchPage}`}>
      <Suspense
        fallback={
          <p className={styles.muted} role="status">
            프로젝트를 불러오는 중…
          </p>
        }
      >
        <ProjectView params={params} />
      </Suspense>
      </main>
    </>
  );
}

async function ProjectView({ params }: { params: PageProps<"/projects/[projectId]">["params"] }) {
  const { projectId } = await params;
  if (!z.uuid().safeParse(projectId).success) notFound();
  const project = await getProject(projectId);
  if (!project) notFound();
  const { workspace } = await requireWorkspace();
  const nextStates = MACHINES.project[project.status as ProjectStatus] ?? [];
  // 작업 목록만 실패하면 프로젝트 정보는 보여 주고 작업 구역에 오류를 알린다(UI-RESP-03)
  let tasks: Awaited<ReturnType<typeof listTasks>> | null = null;
  try {
    tasks = await listTasks(project.id);
  } catch (e) {
    unstable_rethrow(e);
    console.error("[project tasks]", e);
  }
  // 외부 출처 건수(SOURCES-UI-01). 실패해도 출처 화면으로 가는 링크는 보인다
  let sourceCounts: { all: number; unverified: number } | null = null;
  try {
    const sources = await listResearchSources(project.id);
    sourceCounts = { all: sources.length, unverified: sources.filter((x) => x.review_status === "unverified").length };
  } catch (e) {
    unstable_rethrow(e);
    console.error("[project sources]", e);
  }

  // P4A-UI-01: 실행·성과 건수(진입 카드). 실패해도 전용 화면으로 가는 단추는 보인다
  // UX F5: P3 제작·납품 건수(실패하면 카드에 안내만)
  let p3Counts: ProjectProductionCounts | null = null;
  try {
    const r = await getProjectProductionCounts(project.id);
    if (r.ok) p3Counts = r.data;
    else console.error("[project production]", r.code, r.message);
  } catch (e) {
    unstable_rethrow(e);
    console.error("[project production]", e);
  }
  let execCounts: ReturnType<typeof executionCounts> | null = null;
  try {
    const r = await getExecutionBoard(project.id);
    if (r.ok) execCounts = executionCounts(r.data);
    else console.error("[project execution]", r.code, r.message);
  } catch (e) {
    unstable_rethrow(e);
    console.error("[project execution]", e);
  }

  return (
    <>
      <div className={styles.header}>
        <h1 className={`${styles.title} ${styles.titleWrap}`}>{project.title}</h1>
        <span className={styles.badge}>{PROJECT_STATUS_LABELS[project.status] ?? project.status}</span>
      </div>
      <ProjectJumpBar />
      <section className={styles.section} aria-labelledby="project-info">
        <h2 id="project-info" className={styles.subtitle}>
          프로젝트 정보
        </h2>
        <dl className={styles.facts}>
          <dt>종류</dt>
          <dd>
            {PROJECT_KIND_LABELS[project.kind]}
            {project.client_id && (
              <>
                {" · "}
                {/* QA-SOURCES-UI-01 O3: 누르는 높이 44px(글자 크기는 그대로) */}
                <Link href={`/clients/${project.client_id}`} className={styles.touchLink}>
                  {project.client_name}
                </Link>
              </>
            )}
          </dd>
          <dt>사용하는 회사 프로필</dt>
          <dd>{project.profile_version ? `${project.profile_version}번 버전` : "연결된 프로필 없음"}</dd>
          <dt>예산</dt>
          <dd>{project.budget_won != null ? `${formatWon(project.budget_won)}원` : "미정"}</dd>
          <dt>납기</dt>
          <dd>{project.due_at ?? "미정"}</dd>
        </dl>
        {nextStates.length > 0 && (
          <div className={styles.row} aria-label="상태 바꾸기">
            {nextStates.map((to) => (
              <ActionForm
                key={to}
                action={changeProjectStatusAction}
                submitLabel={`${PROJECT_STATUS_LABELS[to]}(으)로`}
                className={styles.row}
                variant="secondary"
              >
                <input type="hidden" name="id" value={project.id} />
                <input type="hidden" name="revision" value={project.revision} />
                <input type="hidden" name="to" value={to} />
              </ActionForm>
            ))}
          </div>
        )}
        {/* UX-SCENARIO-AUDIT-06 D1: 만든 뒤에도 제목·예산·납기를 고친다(Backend updateProjectDetailsAction, revision 비교).
            보관한 프로젝트는 서버가 거절하므로 폼을 보이지 않는다(되돌리려면 위 상태 단추로 진행 중으로) */}
        {project.status !== "archived" && (
          <details data-project-edit="">
            <summary>{PROJECT_EDIT_COPY.summary}</summary>
            <ActionForm action={updateProjectDetailsAction} submitLabel={PROJECT_EDIT_COPY.submit}>
              <input type="hidden" name="id" value={project.id} />
              <input type="hidden" name="revision" value={project.revision} />
              <div className={styles.field}>
                <label htmlFor="pe-title">프로젝트 제목 (필수)</label>
                <input id="pe-title" name="title" defaultValue={project.title} required maxLength={200} />
              </div>
              <div className={styles.field}>
                <label htmlFor="pe-budget">예산 (원)</label>
                <input id="pe-budget" name="budget" inputMode="numeric" defaultValue={budgetInputValue(project.budget_won)} />
              </div>
              <div className={styles.field}>
                <label htmlFor="pe-due">납기</label>
                <input id="pe-due" name="dueAt" type="date" defaultValue={project.due_at ?? ""} />
              </div>
            </ActionForm>
          </details>
        )}
      </section>
      <section className={styles.section} aria-labelledby="tasks">
        <h2 id="tasks" className={styles.subtitle}>
          작업
        </h2>
        {tasks === null ? (
          <>
            <p className={styles.error} role="alert">
              작업 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
            </p>
            <p>
              <Link href={`/projects/${project.id}`} className={`${styles.secondaryButton} ${styles.touchTarget}`}>
                다시 불러오기
              </Link>
            </p>
          </>
        ) : tasks.length === 0 ? (
          <div className={styles.emptyState}>
            <strong>아직 작업이 없습니다.</strong>
            <p className={styles.muted}>아래 &lsquo;새 작업&rsquo;에서 로고 브리프·견적{project.kind === "client" ? "·마케팅 전략" : ""} 작업을 시작할 수 있습니다.</p>
          </div>
        ) : (
          <ul className={styles.list} aria-label="작업 목록">
            {tasks.map((t) => (
              <li key={t.id} className={`${styles.listItem} ${styles.rowItem}`}>
                <span className={styles.rowMain}>
                  {/* UX-SCENARIO-AUDIT-06 D2: 같은 유형이 여럿이어도 구분되게 만든 날짜를 붙인다(AGY 확정, 업무실 시간대) */}
                  <Link href={`/tasks/${t.id}`} className={styles.rowLink}>
                    {taskRowLabel(TASK_TYPE_LABELS[t.type] ?? t.type, formatShortDateIn(t.created_at, workspace.timezone))}
                  </Link>
                </span>
                <span className={styles.badge}>{TASK_STATUS_LABELS[t.status] ?? t.status}</span>
              </li>
            ))}
          </ul>
        )}
        <MobileActionSheet title="새 작업">
        <ActionForm action={createTaskAction} submitLabel="작업 시작" className={styles.row}>
          <input type="hidden" name="projectId" value={project.id} />
          <input type="hidden" name="idempotencyKey" value={randomUUID()} />
          <label htmlFor="task-type">새 작업</label>
          {/* UX-SCENARIO-AUDIT-01 F3: 마지막으로 고른 유형을 기억(브라우저 저장, 실패하면 로고) */}
          <TaskTypeSelect
            fallback="logo_brief"
            options={[
              { value: "logo_brief", label: TASK_TYPE_LABELS.logo_brief },
              { value: "quote", label: TASK_TYPE_LABELS.quote },
              ...(project.kind === "client" ? [{ value: "strategy", label: TASK_TYPE_LABELS.strategy }] : []),
            ]}
          />
        </ActionForm>
        </MobileActionSheet>
      </section>
      {/* P4A-UI-01: 작업 바로 아래 실행·성과 진입(AGY P4-ENTRY-HANDOFF 2절 가 모바일 순서 3번) */}
      {/* UX F5(AGY DESIGN-UX-F245-01 3절): #tasks 아래 · #p4-execution 바로 위 */}
      <ProductionEntryCard counts={p3Counts} />
      <ExecutionEntryCard projectId={project.id} counts={execCounts} />
      <Link className={styles.touchTarget} href={`/projects/${project.id}/detail-page`} prefetch={false}>
        상세페이지 참고 자료 입력
      </Link>
      <Link className={styles.touchTarget} href={`/projects/${project.id}/ad-video`} prefetch={false}>
        광고 영상 제작
      </Link>
      <div id="project-assets">
        <AssetsPanel owner={{ projectId: project.id }} heading="프로젝트 자료" />
      </div>
      <section className={styles.section} aria-labelledby="project-sources">
        <h2 id="project-sources" className={styles.subtitle}>
          외부 출처
        </h2>
        <p className={styles.muted}>
          {sourceCounts === null
            ? "외부 출처 건수를 불러오지 못했습니다."
            : sourceCounts.all === 0
              ? "아직 등록한 외부 출처가 없습니다. 통계·보고서·기사 주소를 적어 두면 콘텐츠 브리프에서 근거로 고를 수 있습니다."
              : `${sourceCounts.all}건${sourceCounts.unverified > 0 ? ` (확인 전 ${sourceCounts.unverified}건)` : ""}`}
        </p>
        <p>
          <Link href={`/projects/${project.id}/sources`} className={`${styles.secondaryButton} ${styles.touchTarget}`}>
            외부 출처 관리
          </Link>
        </p>
      </section>
    </>
  );
}
