import { adminMetadata } from "../../admin-parts";
import { DevPage } from "../dev-parts";
import { TaskListBody } from "../task-list";

export const generateMetadata = () => adminMetadata("개발 문서 · 개발승인 대기중");

/** DEV-DOCS-01 개발승인 대기중(직접 주소 /admin/dev-docs/approvals) */
export default function DevApprovalsPage({ searchParams }: PageProps<"/admin/dev-docs/approvals">) {
  return (
    <DevPage>
      <Body searchParams={searchParams} />
    </DevPage>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/admin/dev-docs/approvals">["searchParams"] }) {
  return (
    <TaskListBody
      href="/admin/dev-docs/approvals"
      tab="approvals"
      title="개발승인 대기중"
      lead="주인님 결정이나 승인이 필요한 작업입니다. 승인은 「관리자 실행요청」의 승인 요청에서 하고, 승인하면 예정으로 갑니다."
      statuses={["awaiting_approval"]}
      cols={["role", "program", "acceptance", "deps", "requests", "updated"]}
      empty="승인을 기다리는 작업이 없습니다."
      sp={await searchParams}
    />
  );
}
