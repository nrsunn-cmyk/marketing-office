import type { ReactNode } from "react";
import type { DevTabHref, TaskStatus, TaskTab } from "@/features/dev-docs/contract";
import { listDevTasks } from "@/features/dev-docs/server";
import styles from "../../ui.module.css";
import { DevHeader, ListError, requireDev, str, TaskFilters, TaskTable } from "./dev-parts";

type Col = Parameters<typeof TaskTable>[0]["cols"][number];

/** 작업 목록 화면 네 개(진행 중·완료·승인 대기·예정)의 공통 본문 */
export async function TaskListBody({
  href,
  tab,
  title,
  lead,
  statuses,
  cols,
  empty,
  sp,
  children,
}: {
  href: DevTabHref;
  tab: TaskTab;
  title: string;
  lead: string;
  statuses: TaskStatus[];
  cols: Col[];
  empty: string;
  sp: Record<string, string | string[] | undefined>;
  children?: (o: Awaited<ReturnType<typeof requireDev>>) => ReactNode;
}) {
  const o = await requireDev();
  const r = await listDevTasks({ tab, role: str(sp.role), program: str(sp.program), status: str(sp.status), q: str(sp.q) });
  return (
    <>
      <DevHeader current={href} title={title} lead={lead} />
      <section className={styles.section} aria-labelledby="dd-list">
        <h2 id="dd-list" className={styles.subtitle}>
          {title} {r.ok ? <span className={styles.muted}>({r.data.length}건)</span> : null}
        </h2>
        <TaskFilters action={href} o={o} statuses={statuses} sp={sp} />
        {r.ok ? <TaskTable rows={r.data} o={o} cols={cols} label={title} empty={empty} /> : <ListError message={r.message} />}
      </section>
      {children?.(o)}
    </>
  );
}
