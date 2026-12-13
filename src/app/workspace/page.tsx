import { Suspense } from "react";
import { AppNav } from "../_components/app-nav";
import styles from "../ui.module.css";
import { WorkspaceOverview } from "./workspace-overview";

export default function WorkspacePage() {
  return (
    <>
      <AppNav showDevelopmentDocs />
      <main className={`${styles.page} ${styles.wide}`}>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              현황을 불러오는 중…
            </p>
          }
        >
          <WorkspaceOverview />
        </Suspense>
      </main>
    </>
  );
}
