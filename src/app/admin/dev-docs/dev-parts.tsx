import Link from "next/link";
import { redirect } from "next/navigation";
import { cache, Suspense, type ReactNode } from "react";
import {
  DEPLOY_LABELS,
  DEV_TABS,
  REQUEST_KIND_LABELS,
  REQUEST_STATUS_LABELS,
  TASK_STATUS_LABELS,
  type DevOverview,
  type DevRequest,
  type DevTabHref,
  type DevTask,
  type TaskStatus,
} from "@/features/dev-docs/contract";
import { getDevTabCounts } from "@/features/dev-docs/approval-server";
import { getDevOverview } from "@/features/dev-docs/server";
import { AppNav } from "../../_components/app-nav";
import styles from "../../ui.module.css";
import { AdminHeader, kstDateTime, requireAdminOr404, TableWrap } from "../admin-parts";
import ad from "../admin.module.css";
import { DevTabBadge } from "./dev-ui-parts";

/**
 * DEV-DOCS-01 개발 문서 관리 화면 공용 부품. 관리자 머리(AdminHeader)·레이아웃은 기존 관리자 화면과 같다.
 * - 하위 메뉴 일곱 개는 각각 직접 주소(운영지침 「관리자 메뉴」).
 * - 문서 원문·요청 본문은 글자 그대로 <pre> 로만 보인다(HTML·Markdown 렌더 없음 → 스크립트가 끼어들 틈이 없다).
 */

export const DEV_NOTICE = "작업·요청·지침의 원본은 DB 한 곳입니다. 화면과 역할 CLI가 같은 원본을 씁니다. 바꾼 내용은 모두 이력과 열람 기록에 남습니다. 비밀번호·인증 코드·API 키는 적지 마세요.";

export function DevPage({ children }: { children: ReactNode }) {
  return (
    <>
      <AppNav adminConsole adminTool="/admin/dev-docs" />
      <main className={`${styles.page} ${styles.wide} ${styles.touchPage}`}>
        <Suspense
          fallback={
            <p className={styles.muted} role="status">
              불러오는 중…
            </p>
          }
        >
          {children}
        </Suspense>
      </main>
    </>
  );
}

/** 관리자 확인 + 프로젝트 멤버 확인 + 기초값 읽기. 관리자가 아니면 404, 멤버가 아니면 최초 등록 화면으로 */
export async function requireDev(): Promise<DevOverview> {
  await requireAdminOr404();
  const o = await getDevOverview();
  if (!o.ok) redirect("/admin/dev-docs/setup");
  return o.data;
}

export function DevHeader({ current, title, lead }: { current: DevTabHref; title: string; lead: string }) {
  return (
    <>
      <AdminHeader current="/admin/dev-docs" title={title} lead={lead} notice={DEV_NOTICE} />
      <nav aria-label="개발 문서 메뉴">
        <ul className={ad.tabs}>
          {DEV_TABS.map((t) => (
            <li key={t.href}>
              <Link href={t.href} className={`${ad.tab} ${t.href === current ? ad.tabActive : ""}`} aria-current={t.href === current ? "page" : undefined}>
                {t.label}
                {/* DEV-DOCS-UI-02: 메뉴마다 실제 건수. 띄어쓰기는 화면 읽기 이름(「개발 진행 중 3건」)용 */}{" "}
                <Suspense fallback={null}>
                  <DevTabCount href={t.href} active={t.href === current} />
                </Suspense>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

/** 메뉴 건수는 한 요청에서 한 번만 읽는다. 못 읽으면 배지만 숨긴다(메뉴는 그대로) */
const devTabCounts = cache(getDevTabCounts);
async function DevTabCount({ href, active }: { href: DevTabHref; active: boolean }) {
  const r = await devTabCounts();
  return r.ok ? <DevTabBadge n={r.data[href]} active={active} /> : null;
}

export const statusLabel = (s: string) => TASK_STATUS_LABELS[s as TaskStatus] ?? s;
export const requestStatusLabel = (s: string) => REQUEST_STATUS_LABELS[s as keyof typeof REQUEST_STATUS_LABELS] ?? s;
export const requestKindLabel = (s: string) => REQUEST_KIND_LABELS[s as keyof typeof REQUEST_KIND_LABELS] ?? s;
export const roleName = (o: DevOverview, code: string | null) => (code ? (o.roleList.find((r) => r.code === code)?.name ?? code) : "—");
export const programName = (o: DevOverview, code: string | null) => (code ? (o.programList.find((r) => r.code === code)?.name ?? code) : "—");
export const taskHref = (key: string) => `/admin/dev-docs/tasks/${encodeURIComponent(key)}`;
export const requestHref = (key: string) => `/admin/dev-docs/requests?key=${encodeURIComponent(key)}`;
export const str = (v: unknown) => (typeof v === "string" ? v : "");

/** 목록 거르기(GET). 역할·프로그램·상태·검색어 */
export function TaskFilters({ action, o, statuses, sp }: { action: string; o: DevOverview; statuses: TaskStatus[]; sp: Record<string, unknown> }) {
  return (
    <form className={ad.filters} aria-label="작업 거르기" action={action}>
      <div className={styles.field}>
        <label htmlFor="f-role">담당 역할</label>
        <select id="f-role" name="role" defaultValue={str(sp.role)}>
          <option value="">전체</option>
          {o.roleList.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor="f-program">프로그램</label>
        <select id="f-program" name="program" defaultValue={str(sp.program)}>
          <option value="">전체</option>
          {o.programList.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      {statuses.length > 1 && (
        <div className={styles.field}>
          <label htmlFor="f-status">상태</label>
          <select id="f-status" name="status" defaultValue={str(sp.status)}>
            <option value="">전체</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {TASK_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className={styles.field}>
        <label htmlFor="f-q">검색(작업 ID·제목)</label>
        <input id="f-q" name="q" defaultValue={str(sp.q)} maxLength={100} />
      </div>
      <button type="submit" className={styles.secondaryButton}>
        조회
      </button>
    </form>
  );
}

type Col = "role" | "program" | "status" | "next" | "blocked" | "evidence" | "deploy" | "priority" | "deps" | "acceptance" | "updated" | "completed" | "requests";
const COL_LABEL: Record<Col, string> = {
  role: "담당",
  program: "프로그램",
  status: "상태",
  next: "다음 단계",
  blocked: "막힌 이유",
  evidence: "근거",
  deploy: "배포",
  priority: "우선순위",
  deps: "선행 작업",
  acceptance: "완료 조건",
  updated: "마지막 갱신",
  completed: "완료일",
  requests: "미처리 요청",
};

function cell(c: Col, t: DevTask, o: DevOverview): ReactNode {
  switch (c) {
    case "role":
      return `${roleName(o, t.role ?? t.plannedRole)}${t.role ? "" : t.plannedRole ? "(예정)" : ""}${t.session ? ` · ${t.session}` : ""}`;
    case "program":
      return programName(o, t.program);
    case "status":
      return statusLabel(t.status);
    case "next":
      return t.nextStep ?? "—";
    case "blocked":
      return t.status === "blocked" ? (t.blockedReason ?? "—") : "—";
    case "evidence":
      return t.resultLinks.length ? t.resultLinks.map((e) => e.ref ?? e.note).filter(Boolean).slice(-3).join(", ") : "—";
    case "deploy":
      return `${DEPLOY_LABELS[t.deployStatus] ?? t.deployStatus}${t.deployVersion ? ` · ${t.deployVersion}` : ""}`;
    case "priority":
      return t.priority;
    case "deps":
      return t.dependsOn.length ? t.dependsOn.map((d) => (t.openDeps.includes(d) ? `${d}(미완료)` : d)).join(", ") : "—";
    case "acceptance":
      return t.acceptance ?? "—";
    case "updated":
      return kstDateTime(t.updatedAt);
    case "completed":
      return kstDateTime(t.completedAt);
    case "requests":
      return t.openRequests;
  }
}

export function TaskTable({ rows, o, cols, label, empty }: { rows: DevTask[]; o: DevOverview; cols: Col[]; label: string; empty: string }) {
  if (rows.length === 0)
    return (
      <div className={styles.emptyState}>
        <strong>{empty}</strong>
      </div>
    );
  return (
    <TableWrap label={label}>
      <table className={styles.table}>
        <caption className={styles.srOnly}>
          {label} {rows.length}건
        </caption>
        <thead>
          <tr>
            <th scope="col">작업</th>
            {cols.map((c) => (
              <th key={c} scope="col">
                {COL_LABEL[c]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td data-label="작업" className={ad.wrapCell}>
                <Link href={taskHref(t.key)}>
                  <strong>{t.key}</strong>
                </Link>
                <br />
                {t.title}
              </td>
              {cols.map((c) => (
                <td key={c} data-label={COL_LABEL[c]} className={ad.wrapCell}>
                  {cell(c, t, o)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

export function RequestTable({ rows, label, empty }: { rows: DevRequest[]; label: string; empty: string }) {
  if (rows.length === 0)
    return (
      <div className={styles.emptyState}>
        <strong>{empty}</strong>
      </div>
    );
  return (
    <TableWrap label={label}>
      <table className={styles.table}>
        <caption className={styles.srOnly}>
          {label} {rows.length}건
        </caption>
        <thead>
          <tr>
            <th scope="col">요청</th>
            <th scope="col">유형</th>
            <th scope="col">상태</th>
            <th scope="col">작업</th>
            <th scope="col">요청자 → 대상</th>
            <th scope="col">처리</th>
            <th scope="col">갱신</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td data-label="요청" className={ad.wrapCell}>
                <Link href={requestHref(r.key)}>
                  <strong>{r.key}</strong>
                </Link>
                <br />
                {r.title}
              </td>
              <td data-label="유형">{requestKindLabel(r.kind)}</td>
              <td data-label="상태">{requestStatusLabel(r.status)}</td>
              <td data-label="작업">{r.taskKey ? <Link href={taskHref(r.taskKey)}>{r.taskKey}</Link> : "—"}</td>
              <td data-label="요청자 → 대상">
                {r.requesterRole} → {r.targetRole ?? "—"}
              </td>
              <td data-label="처리" className={ad.wrapCell}>
                {r.decidedBy ? `판단 ${r.decidedBy} ${kstDateTime(r.decidedAt)}` : ""}
                {r.executedBy ? `${r.decidedBy ? " · " : ""}실행 ${r.executedBy} ${kstDateTime(r.executedAt)}` : ""}
                {!r.decidedBy && !r.executedBy ? "—" : ""}
              </td>
              <td data-label="갱신">{kstDateTime(r.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** 목록 화면 공통: 머리 + 거르기 + 표 */
export function ListError({ message }: { message: string }) {
  return (
    <p className={styles.error} role="alert">
      {message}
    </p>
  );
}
