"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isRequestKind, isTaskStatus, REQUEST_ACTIONS, type Evidence, type LineChange, type RequestAction } from "@/features/dev-docs/contract";
import {
  checkDevRevision,
  createDevRequest,
  decideDevRequest,
  bootstrapDevProject,
  saveDevTask,
  setDevDeploy,
  setDevMember,
  transitionDevTask,
} from "@/features/dev-docs/server";
import type { FormState } from "../../_components/form-state";

/**
 * DEV-DOCS-01 개발 문서 화면의 서버 동작. 계약 함수(src/features/dev-docs/server.ts)만 부른다.
 * 폼마다 숨은 idem(멱등 키)과 version(화면이 본 판)을 싣는다. 판이 다르면 CONFLICT 안내.
 */

const t = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const n = (fd: FormData, k: string) => {
  const v = Number(t(fd, k));
  return Number.isInteger(v) ? v : NaN;
};
const lines = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);
const refresh = () => revalidatePath("/admin/dev-docs", "layout");

/** 근거 칸: 한 줄에 하나(커밋·PR·시험 로그·배포 식별자·문서) */
const parseEvidence = (s: string): Evidence[] => lines(s.replace(/,/g, "\n")).slice(0, 20).map((ref) => ({ type: /^[0-9a-f]{7,40}$/i.test(ref) ? "commit" : "ref", ref }));

export async function saveTaskAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const v = t(fd, "version");
  const create = v === "";
  const r = await saveDevTask(
    {
      key: t(fd, "key"),
      title: t(fd, "title"),
      program: t(fd, "program"),
      category: t(fd, "category"),
      role: t(fd, "role"),
      session: t(fd, "session"),
      plannedRole: t(fd, "plannedRole"),
      priority: n(fd, "priority") || 3,
      dependsOn: lines(t(fd, "dependsOn")),
      scopeFiles: t(fd, "scopeFiles"),
      scopeExec: t(fd, "scopeExec"),
      acceptance: t(fd, "acceptance"),
      nextStep: t(fd, "nextStep"),
      resumeCondition: t(fd, "resumeCondition"),
    },
    create ? null : Number(v),
    t(fd, "idem"),
  );
  if (!r.ok) return { message: r.message };
  refresh();
  if (create) redirect(`/admin/dev-docs/tasks/${encodeURIComponent(r.data.key)}`);
  return { ok: true, message: `${r.data.key} 작업을 저장했습니다.` };
}

export async function transitionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const to = t(fd, "to");
  if (!isTaskStatus(to)) return { message: "바꿀 상태를 골라 주세요." };
  const r = await transitionDevTask(
    { key: t(fd, "key"), to, expectedVersion: n(fd, "version"), note: t(fd, "note"), evidence: parseEvidence(t(fd, "evidence")), reviewer: t(fd, "reviewer") },
    t(fd, "idem"),
  );
  if (!r.ok) return { message: r.message };
  refresh();
  return { ok: true, message: `${r.data.key} 상태를 바꿨습니다.` };
}

export async function deployAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const deploy = t(fd, "deploy");
  if (deploy !== "local" && deploy !== "undeployed" && deploy !== "deployed") return { message: "배포 상태를 골라 주세요." };
  const r = await setDevDeploy({ key: t(fd, "key"), deploy, version: t(fd, "deployVersion"), evidence: t(fd, "deployEvidence"), expectedVersion: n(fd, "version") }, t(fd, "idem"));
  if (!r.ok) return { message: r.message };
  refresh();
  return { ok: true, message: "배포 상태를 기록했습니다." };
}

/** 문서 수정안 폼: 바꿀 줄 범위(시작~끝)와 새 글. 끼우기는 끝 = 시작 - 1 */
function revisionChanges(fd: FormData): LineChange[] | null {
  const start = n(fd, "lineStart");
  const end = t(fd, "lineEnd") === "" ? start : n(fd, "lineEnd");
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  return [{ start, end, text: t(fd, "lineText").replace(/\r\n?/g, "\n") }];
}

export async function createRequestAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const kind = t(fd, "kind");
  if (!isRequestKind(kind)) return { message: "요청 유형을 골라 주세요." };
  const changes = kind === "doc_revision" ? revisionChanges(fd) : null;
  if (kind === "doc_revision" && !changes) return { message: "바꿀 줄 번호를 숫자로 입력해 주세요." };
  const r = await createDevRequest(
    {
      kind,
      title: t(fd, "title"),
      body: t(fd, "body"),
      taskKey: t(fd, "taskKey"),
      targetRole: t(fd, "targetRole"),
      scope: t(fd, "scope"),
      execAction: t(fd, "execAction"),
      execTarget: t(fd, "execTarget"),
      execPrecondition: t(fd, "execPrecondition"),
      execVerifyAt: t(fd, "execVerifyAt"),
      docPath: t(fd, "docPath"),
      baseSha: t(fd, "baseSha"),
      changes,
      nextCheck: t(fd, "nextCheck"),
    },
    t(fd, "idem"),
  );
  if (!r.ok) return { message: r.message };
  refresh();
  return { ok: true, message: r.data.duplicate ? `같은 범위의 요청 ${r.data.key}이(가) 이미 처리 중입니다. 그 요청을 확인해 주세요.` : `${r.data.key} 요청을 만들었습니다.` };
}

export async function decideRequestAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const action = t(fd, "action") as RequestAction;
  if (!(REQUEST_ACTIONS as readonly string[]).includes(action)) return { message: "처리를 골라 주세요." };
  let ranges: Array<{ start: number; end: number }> | undefined;
  if (action === "conflict") {
    const raw = t(fd, "ranges");
    try {
      const v = raw ? (JSON.parse(raw) as unknown) : [];
      ranges = Array.isArray(v) ? (v as Array<{ start: number; end: number }>).filter((x) => Number.isInteger(x?.start) && Number.isInteger(x?.end)).slice(0, 200) : [];
    } catch {
      ranges = [];
    }
  }
  const r = await decideDevRequest(
    { key: t(fd, "key"), action, expectedVersion: n(fd, "version"), note: t(fd, "note"), evidence: t(fd, "evidence"), commit: t(fd, "commit"), appliedSha: t(fd, "appliedSha"), ranges },
    t(fd, "idem"),
  );
  if (!r.ok) return { message: r.message };
  refresh();
  return { ok: true, message: `${r.data.key}: 처리를 기록했습니다.` };
}

/** 수정안 충돌 확인 → 겹치면 충돌로 기록(겹친 줄·재개 조건), 안 겹치면 결과만 알린다 */
export async function checkRevisionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const key = t(fd, "key");
  const c = await checkDevRevision(key);
  if (!c.ok) return { message: c.message };
  if (c.data.state === "clean") return { ok: true, message: "기준 판 이후 원문이 바뀌지 않았습니다. 그대로 반영할 수 있습니다." };
  if (c.data.state === "missing") return { message: "기준 판 원문을 찾을 수 없습니다. 원문을 다시 동기화해 주세요." };
  if (c.data.state === "stale") return { ok: true, message: `원문이 바뀌었지만 수정안과 겹치지 않습니다(바뀐 줄 ${c.data.changed.map((r) => `${r.start}~${r.end}`).join(", ")}). 최신 원문 기준으로 줄 번호를 다시 맞춰 반영하세요.` };
  const where = c.data.ranges.map((r) => (r.end < r.start ? `${r.start - 1}줄 뒤` : `${r.start}~${r.end}줄`)).join(", ");
  const r = await decideDevRequest(
    { key, action: "conflict", expectedVersion: c.data.version, note: `${where}이(가) 기준 판 이후 바뀌어 겹칩니다. 재개 조건: 최신 원문을 열어 수정안을 다시 작성`, ranges: c.data.ranges },
    t(fd, "idem"),
  );
  if (!r.ok) return { message: r.message };
  refresh();
  return { tone: "warn", message: `충돌로 기록했습니다: ${where}.` };
}

/** 최초 등록(멤버 0명인 프로젝트에 나를 master 로). 성공하면 한눈에 보기로 */
export async function bootstrapAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await bootstrapDevProject(t(fd, "slug") || "nadaum", t(fd, "name"));
  if (!r.ok) return { message: r.message };
  refresh();
  redirect("/admin/dev-docs");
}

/** 멤버 넣기·역할 바꾸기. role 이 'remove' 면 빼기 */
export async function setMemberAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const role = t(fd, "role");
  const r = await setDevMember(t(fd, "email"), role === "remove" ? null : role);
  if (!r.ok) return { message: r.message };
  refresh();
  return { ok: true, message: r.data.removed ? "멤버에서 뺐습니다. 그 계정의 역할 CLI 도 바로 막힙니다." : "멤버 역할을 저장했습니다." };
}
