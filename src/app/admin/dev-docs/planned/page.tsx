import styles from "../../../ui.module.css";
import { adminMetadata } from "../../admin-parts";
import { DevPage } from "../dev-parts";
import { TaskForm } from "../task-form";
import { TaskListBody } from "../task-list";

export const generateMetadata = () => adminMetadata("개발 문서 · 개발 예정");

/** DEV-DOCS-01 개발 예정(직접 주소 /admin/dev-docs/planned): 착수 전·반려 작업 + 새 작업 만들기 */
export default function DevPlannedPage({ searchParams }: PageProps<"/admin/dev-docs/planned">) {
  return (
    <DevPage>
      <Body searchParams={searchParams} />
    </DevPage>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/admin/dev-docs/planned">["searchParams"] }) {
  return (
    <TaskListBody
      href="/admin/dev-docs/planned"
      tab="planned"
      title="개발 예정"
      lead="착수 전 작업입니다. 우선순위·담당 예정·선행 작업·완료 조건·다음 첫 단계를 봅니다. 계획(담당 예정)과 실제 배정(담당)은 따로 기록합니다."
      statuses={["planned", "rejected"]}
      cols={["priority", "role", "program", "deps", "acceptance", "next", "updated"]}
      empty="예정된 작업이 없습니다. 아래에서 새 작업을 만드세요."
      sp={await searchParams}
    >
      {(o) => (
        <section className={styles.section} aria-labelledby="new-task" id="new-task">
          <h2 id="new-task-title" className={styles.subtitle}>
            새 작업 만들기
          </h2>
          <TaskForm o={o} />
        </section>
      )}
    </TaskListBody>
  );
}
