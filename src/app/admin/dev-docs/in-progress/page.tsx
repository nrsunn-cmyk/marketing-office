import { adminMetadata } from "../../admin-parts";
import { DevPage } from "../dev-parts";
import { TaskListBody } from "../task-list";

export const generateMetadata = () => adminMetadata("개발 문서 · 개발 진행 중");

/** DEV-DOCS-01 개발 진행 중(직접 주소 /admin/dev-docs/in-progress) */
export default function DevInProgressPage({ searchParams }: PageProps<"/admin/dev-docs/in-progress">) {
  return (
    <DevPage>
      <Body searchParams={searchParams} />
    </DevPage>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/admin/dev-docs/in-progress">["searchParams"] }) {
  return (
    <TaskListBody
      href="/admin/dev-docs/in-progress"
      tab="in_progress"
      title="개발 진행 중"
      lead="진행 중·검수 대기·차단된 작업입니다. 담당·범위·막힌 이유·다음 단계·근거를 봅니다."
      statuses={["in_progress", "in_review", "blocked"]}
      cols={["status", "role", "program", "next", "blocked", "evidence", "requests", "updated"]}
      empty="진행 중인 작업이 없습니다."
      sp={await searchParams}
    />
  );
}
