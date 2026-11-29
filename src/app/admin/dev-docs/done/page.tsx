import { adminMetadata } from "../../admin-parts";
import { DevPage } from "../dev-parts";
import { TaskListBody } from "../task-list";

export const generateMetadata = () => adminMetadata("개발 문서 · 개발완료");

/** DEV-DOCS-01 개발완료(직접 주소 /admin/dev-docs/done) */
export default function DevDonePage({ searchParams }: PageProps<"/admin/dev-docs/done">) {
  return (
    <DevPage>
      <Body searchParams={searchParams} />
    </DevPage>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/admin/dev-docs/done">["searchParams"] }) {
  return (
    <TaskListBody
      href="/admin/dev-docs/done"
      tab="done"
      title="개발완료"
      lead="판정이 끝난 작업입니다. 완료일·검수자·근거·배포 상태(로컬 완료·미배포·배포 완료)를 따로 봅니다."
      statuses={["done"]}
      cols={["role", "program", "completed", "evidence", "deploy"]}
      empty="완료된 작업이 없습니다."
      sp={await searchParams}
    />
  );
}
