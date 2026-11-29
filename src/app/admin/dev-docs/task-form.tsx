import { randomUUID } from "node:crypto";
import type { DevOverview, DevTask } from "@/features/dev-docs/contract";
import { ActionForm } from "../../_components/action-form";
import styles from "../../ui.module.css";
import { saveTaskAction } from "./actions";

/** DEV-DOCS-01 작업 만들기·고치기 폼(서버 컴포넌트). task 가 있으면 고치기(작업 ID 고정, 숨은 판 번호) */
export function TaskForm({ o, task }: { o: DevOverview; task?: DevTask }) {
  const id = (k: string) => `${task ? "edit" : "new"}-${k}`;
  return (
    <ActionForm action={saveTaskAction} submitLabel={task ? "작업 저장" : "작업 만들기"} pendingLabel="저장 중…">
      <input type="hidden" name="idem" value={randomUUID()} />
      <input type="hidden" name="version" value={task ? task.version : ""} />
      <div className={styles.field}>
        <label htmlFor={id("key")}>작업 ID</label>
        {task ? (
          <input id={id("key")} name="key" value={task.key} readOnly />
        ) : (
          <input id={id("key")} name="key" required maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9-]{1,63}" placeholder="예: DEV-DOCS-02" autoComplete="off" />
        )}
      </div>
      <div className={styles.field}>
        <label htmlFor={id("title")}>제목</label>
        <input id={id("title")} name="title" required maxLength={200} defaultValue={task?.title ?? ""} />
      </div>
      <div className={styles.field}>
        <label htmlFor={id("program")}>프로그램</label>
        <select id={id("program")} name="program" defaultValue={task?.program ?? ""}>
          <option value="">없음</option>
          {o.programList.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor={id("category")}>카테고리(선택)</label>
        <input id={id("category")} name="category" maxLength={60} defaultValue={task?.category ?? ""} />
      </div>
      <div className={styles.field}>
        <label htmlFor={id("role")}>담당 역할(실제 배정)</label>
        <select id={id("role")} name="role" defaultValue={task?.role ?? ""}>
          <option value="">아직 배정 안 함</option>
          {o.roleList.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor={id("plannedRole")}>담당 예정 역할(계획)</label>
        <select id={id("plannedRole")} name="plannedRole" defaultValue={task?.plannedRole ?? ""}>
          <option value="">없음</option>
          {o.roleList.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor={id("session")}>세션(선택)</label>
        <input id={id("session")} name="session" maxLength={60} defaultValue={task?.session ?? ""} placeholder="예: CC-BACK-01" />
      </div>
      <div className={styles.field}>
        <label htmlFor={id("priority")}>우선순위(1 가장 높음 ~ 5)</label>
        <input id={id("priority")} name="priority" type="number" min={1} max={5} defaultValue={task?.priority ?? 3} />
      </div>
      <div className={styles.field}>
        <label htmlFor={id("dependsOn")}>선행 작업 ID(쉼표나 줄바꿈으로 구분)</label>
        <input id={id("dependsOn")} name="dependsOn" maxLength={1000} defaultValue={task?.dependsOn.join(", ") ?? ""} />
      </div>
      <div className={styles.field}>
        <label htmlFor={id("scopeFiles")}>허용 파일 범위</label>
        <textarea id={id("scopeFiles")} name="scopeFiles" maxLength={2000} defaultValue={task?.scopeFiles ?? ""} />
      </div>
      <div className={styles.field}>
        <label htmlFor={id("scopeExec")}>허용 실행 범위</label>
        <textarea id={id("scopeExec")} name="scopeExec" maxLength={2000} defaultValue={task?.scopeExec ?? ""} placeholder="예: 로컬 스택만, 운영 DB·main·push 없음" />
      </div>
      <div className={styles.field}>
        <label htmlFor={id("acceptance")}>검수 기준·완료 조건</label>
        <textarea id={id("acceptance")} name="acceptance" maxLength={2000} defaultValue={task?.acceptance ?? ""} />
      </div>
      <div className={styles.field}>
        <label htmlFor={id("nextStep")}>다음 첫 단계</label>
        <input id={id("nextStep")} name="nextStep" maxLength={1000} defaultValue={task?.nextStep ?? ""} />
      </div>
      <div className={styles.field}>
        <label htmlFor={id("resumeCondition")}>재개 조건(차단·반려 때)</label>
        <input id={id("resumeCondition")} name="resumeCondition" maxLength={1000} defaultValue={task?.resumeCondition ?? ""} />
      </div>
    </ActionForm>
  );
}
