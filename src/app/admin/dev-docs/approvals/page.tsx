import { listDevApprovalDeliveries } from "@/features/dev-docs/approval-server";
import { listDevRequests } from "@/features/dev-docs/server";
import styles from "../../../ui.module.css";
import { adminMetadata } from "../../admin-parts";
import { DevPage, ListError } from "../dev-parts";
import { ApprovalQueue, DeliveryTable, pendingApprovals } from "../dev-ui-parts";
import { TaskListBody } from "../task-list";

export const generateMetadata = () => adminMetadata("개발 문서 · 개발승인 대기중");

/** DEV-DOCS-01 개발승인 대기중(직접 주소 /admin/dev-docs/approvals). DEV-DOCS-UI-02: 여기서 바로 승인·반려, 결정·CLI 수신 표시 */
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
      lead="주인님 결정이나 승인이 필요한 작업입니다. 아래 「승인 요청」에서 바로 승인하거나 반려할 수 있고, 승인하면 예정으로 갑니다."
      statuses={["awaiting_approval"]}
      cols={["role", "program", "acceptance", "deps", "requests", "updated"]}
      empty="승인을 기다리는 작업이 없습니다."
      sp={await searchParams}
    >
      {() => <ApprovalPanels />}
    </TaskListBody>
  );
}

async function ApprovalPanels() {
  const [reqs, deliveries] = await Promise.all([listDevRequests({ kind: "approval" }), listDevApprovalDeliveries()]);
  return (
    <>
      <section className={styles.section} aria-labelledby="dd-approve">
        <h2 id="dd-approve" className={styles.subtitle}>
          승인 요청 {reqs.ok ? <span className={styles.muted}>({pendingApprovals(reqs.data).length}건)</span> : null}
        </h2>
        {reqs.ok ? <ApprovalQueue rows={reqs.data} /> : <ListError message={reqs.message} />}
      </section>
      <section className={styles.section} aria-labelledby="dd-delivery">
        <h2 id="dd-delivery" className={styles.subtitle}>
          결정과 CLI 수신 {deliveries.ok ? <span className={styles.muted}>({deliveries.data.length}건)</span> : null}
        </h2>
        <p className={styles.muted}>승인·반려한 결정이 담당 역할 CLI에 전달됐는지 보여 줍니다. 「수신 대기」는 그 CLI가 아직 결정을 받아 가지 않았다는 뜻입니다.</p>
        {deliveries.ok ? <DeliveryTable rows={deliveries.data} /> : <ListError message={deliveries.message} />}
      </section>
    </>
  );
}
