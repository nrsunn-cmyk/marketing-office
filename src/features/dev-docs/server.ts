import "server-only";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import {
  DEV_PROJECT,
  DOC_CONTENT_MAX,
  isDocLayer,
  isRequestKind,
  isTaskStatus,
  REQUEST_ACTIONS,
  type DeployStatus,
  type DevDoc,
  type DevDocSummary,
  type DevOverview,
  type DevRequest,
  type DevTask,
  type DevTaskEvent,
  type Evidence,
  type LineChange,
  type RequestAction,
  type TaskStatus,
  type TaskTab,
} from "./contract";
import { checkRevision } from "./diff";

/**
 * DEV-DOCS-01 개발 문서 관리 서버 함수. 화면은 이 함수만 부른다.
 * - 관리자 판별·프로젝트 소속·열람 기록은 DB 정의자 RPC 가 한다. 관리자가 아니면 NOT_FOUND(화면은 notFound()).
 * - 쓰기는 모두 멱등 키(idem, 폼마다 새 UUID)와 화면이 본 판(version)을 함께 보낸다.
 * - 서버 기록(console)에는 오류 코드만.
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const rpcClient = async () => (await createSupabaseServerClient()) as unknown as Rpc;

const MSG = {
  notFound: "페이지를 찾을 수 없습니다.",
  error: "개발 문서 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  conflict: "다른 곳에서 먼저 바꿨습니다. 새로 고친 뒤 다시 시도해 주세요.",
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const TASK_KEY_RE = /^[A-Z0-9][A-Z0-9-]{1,63}$/;
export const REQUEST_KEY_RE = /^REQ-\d{6}$/;

/** DB 오류 → 결과. 「VALIDATION: 칸: 문구」는 문구만, NOT_FOUND 는 DB 문구 그대로(작업·요청·문서). 관리자 아님은 페이지 없음 */
export function devDbFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", MSG.notFound);
  const v = /^\s*(VALIDATION|NOT_FOUND):\s*(?:[a-zA-Z_]+:\s*)?(.+)$/s.exec(m);
  if (v && /[가-힣]/.test(v[2]!)) {
    const t = v[2]!.trim();
    return fail(v[1] as "VALIDATION" | "NOT_FOUND", t.endsWith(".") ? t : `${t}.`);
  }
  if (/^\s*CONFLICT:/.test(m)) return fail("CONFLICT", MSG.conflict);
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", MSG.error);
}

/** RPC 한 번. map 이 null 이면(모양이 다름) 일반 오류. T 는 부르는 쪽 반환 형식에서 정해진다(모양 확인은 map 의 최소 확인뿐) */
async function call<T>(fn: string, args: Record<string, unknown>, map: (d: unknown) => unknown): Promise<Result<T>> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc(fn, args);
  if (error) return devDbFail(fn, error);
  const v = map(data);
  return v === null || v === undefined ? fail("ERROR", MSG.error) : ok(v as T);
}
const asObj = (d: unknown): object | null => (d && typeof d === "object" && !Array.isArray(d) ? d : null);
const asArr = (d: unknown): unknown[] | null => (Array.isArray(d) ? d : null);
const idemOk = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);
const IDEM_MSG = "화면을 새로 고친 뒤 다시 시도해 주세요.";
const trimOrNull = (v: unknown, max: number) => {
  const t = typeof v === "string" ? v.trim() : "";
  return t ? t.slice(0, max) : null;
};

// ─────────────── 읽기 ───────────────
export const getDevOverview = (project = DEV_PROJECT) => call<DevOverview>("admin_dev_overview", { p_project: project }, asObj);

export function listDevTasks(input: { tab: TaskTab; role?: string | null; program?: string | null; status?: string | null; q?: string | null }, project = DEV_PROJECT) {
  const q = typeof input.q === "string" ? input.q.trim().slice(0, 100) : "";
  return call<DevTask[]>(
    "admin_dev_list_tasks",
    {
      p_project: project,
      p_tab: input.tab,
      p_role: input.role || null,
      p_program: input.program || null,
      p_status: isTaskStatus(input.status) ? input.status : null,
      p_q: q || null,
    },
    asArr,
  );
}

export async function getDevTask(key: string, project = DEV_PROJECT): Promise<Result<DevTask & { events: DevTaskEvent[]; requests: DevRequest[] }>> {
  if (!TASK_KEY_RE.test(key)) return fail("NOT_FOUND", "작업을 찾을 수 없습니다.");
  return call("admin_dev_get_task", { p_project: project, p_key: key }, asObj);
}

export function listDevRequests(input: { status?: string | null; kind?: string | null; role?: string | null } = {}, project = DEV_PROJECT) {
  return call<DevRequest[]>(
    "admin_dev_list_requests",
    { p_project: project, p_status: input.status || null, p_kind: isRequestKind(input.kind) ? input.kind : null, p_role: input.role || null },
    asArr,
  );
}

export async function getDevRequest(key: string, project = DEV_PROJECT): Promise<Result<DevRequest & { events: Array<{ kind: string; actor: string; note: string | null; at: string }> }>> {
  if (!REQUEST_KEY_RE.test(key)) return fail("NOT_FOUND", "요청을 찾을 수 없습니다.");
  return call("admin_dev_get_request", { p_project: project, p_key: key }, asObj);
}

export function listDevDocs(input: { q?: string | null; layer?: string | null } = {}, project = DEV_PROJECT) {
  const q = typeof input.q === "string" ? input.q.trim().slice(0, 100) : "";
  return call<DevDocSummary[]>("admin_dev_list_docs", { p_project: project, p_q: q || null, p_layer: isDocLayer(input.layer) ? input.layer : null }, asArr);
}

export async function getDevDoc(path: string, project = DEV_PROJECT): Promise<Result<DevDoc>> {
  if (typeof path !== "string" || path.length > 300 || path.includes("..") || path.startsWith("/")) return fail("NOT_FOUND", "문서를 찾을 수 없습니다.");
  return call("admin_dev_get_doc", { p_project: project, p_path: path }, asObj);
}

/**
 * DEV-DOCS-GUIDE-EDIT-02 지침 원문 웹 저장. baseSha = 화면이 연 판의 sha256. 그사이 바뀌었으면 CONFLICT.
 * 지금 원문과 같은 내용이면 바꾸지 않고 성공(changed=false). 줄바꿈은 LF 로 맞춘다(브라우저 폼은 CRLF 로 보낸다 — 파일과 해시가 어긋나지 않게).
 * 저장소 파일에는 CLI pull 로만 간다(그 전까지 syncState = web_ahead).
 */
export async function saveDevGuide(
  input: { path: string; baseSha: string; content: string },
  project = DEV_PROJECT,
): Promise<Result<{ path: string; sha256: string; changed: boolean; syncState: string }>> {
  const path = typeof input.path === "string" ? input.path : "";
  if (!path || path.length > 300 || path.includes("..") || path.startsWith("/") || path.includes("\\")) return fail("NOT_FOUND", "문서를 찾을 수 없습니다.");
  if (typeof input.baseSha !== "string" || !/^[0-9a-f]{64}$/.test(input.baseSha)) return fail("VALIDATION", "원문 판 정보가 올바르지 않습니다. 화면을 새로 고쳐 주세요.");
  const content = typeof input.content === "string" ? input.content.replace(/\r\n?/g, "\n") : "";
  if (!content.trim()) return fail("VALIDATION", "지침 원문을 비울 수 없습니다.");
  if (content.length > DOC_CONTENT_MAX) return fail("VALIDATION", "지침 원문은 200,000자 이하로 입력해 주세요.");
  return call("admin_dev_save_doc", { p_project: project, p_path: path, p_base_sha: input.baseSha, p_content: content }, asObj);
}

/** 수정안 충돌 확인: 기준 판과 지금 원문을 줄 단위로 비교(판정만, 기록은 decideDevRequest('conflict')) */
export async function checkDevRevision(key: string, project = DEV_PROJECT) {
  if (!REQUEST_KEY_RE.test(key)) return fail("NOT_FOUND", "수정안을 찾을 수 없습니다.");
  const r = await call<{ baseContent: string | null; currentContent: string | null; changes: LineChange[] | null; baseSha: string; currentSha: string | null; version: number }>(
    "admin_dev_revision_bases",
    { p_project: project, p_key: key },
    asObj,
  );
  if (!r.ok) return r;
  return ok({ ...checkRevision(r.data.baseContent, r.data.currentContent, r.data.changes ?? []), baseSha: r.data.baseSha, currentSha: r.data.currentSha, version: r.data.version });
}

// ─────────────── 쓰기 ───────────────
export interface DevTaskInput {
  key: string;
  title?: string;
  program?: string | null;
  category?: string | null;
  role?: string | null;
  session?: string | null;
  plannedRole?: string | null;
  priority?: number;
  dependsOn?: string[];
  scopeFiles?: string | null;
  scopeExec?: string | null;
  acceptance?: string | null;
  nextStep?: string | null;
  resumeCondition?: string | null;
}

/** expectedVersion 이 null 이면 새로 만들기 */
export async function saveDevTask(input: DevTaskInput, expectedVersion: number | null, idem: string, project = DEV_PROJECT): Promise<Result<DevTask>> {
  if (!idemOk(idem)) return fail("VALIDATION", IDEM_MSG);
  const key = typeof input?.key === "string" ? input.key.trim().toUpperCase() : "";
  if (!TASK_KEY_RE.test(key)) return fail("VALIDATION", "작업 ID는 영문 대문자·숫자·-로 2~64자입니다.");
  if (expectedVersion === null && !(typeof input.title === "string" && input.title.trim())) return fail("VALIDATION", "작업 제목을 입력해 주세요.");
  if (input.priority !== undefined && !(Number.isInteger(input.priority) && input.priority >= 1 && input.priority <= 5)) return fail("VALIDATION", "우선순위는 1~5입니다.");
  const deps = (input.dependsOn ?? []).map((d) => d.trim().toUpperCase()).filter(Boolean);
  if (deps.some((d) => !TASK_KEY_RE.test(d))) return fail("VALIDATION", "선행 작업 ID 형식을 확인해 주세요.");
  const task: Record<string, unknown> = { key };
  const put = (k: keyof DevTaskInput, max: number) => {
    if (input[k] !== undefined) task[k] = trimOrNull(input[k], max) ?? "";
  };
  put("title", 200);
  put("program", 40);
  put("category", 60);
  put("role", 30);
  put("session", 60);
  put("plannedRole", 30);
  put("scopeFiles", 2000);
  put("scopeExec", 2000);
  put("acceptance", 2000);
  put("nextStep", 1000);
  put("resumeCondition", 1000);
  if (input.priority !== undefined) task.priority = input.priority;
  if (input.dependsOn !== undefined) task.dependsOn = [...new Set(deps)];
  return call<DevTask>("admin_dev_upsert_task", { p_project: project, p_task: task, p_expected_version: expectedVersion, p_idem: idem }, asObj);
}

export async function transitionDevTask(
  input: { key: string; to: TaskStatus; expectedVersion: number; note?: string | null; evidence?: Evidence[]; reviewer?: string | null },
  idem: string,
  project = DEV_PROJECT,
): Promise<Result<DevTask>> {
  if (!idemOk(idem)) return fail("VALIDATION", IDEM_MSG);
  if (!TASK_KEY_RE.test(input?.key ?? "") || !isTaskStatus(input.to) || !Number.isInteger(input.expectedVersion)) return fail("VALIDATION", "작업 상태를 바꿀 수 없습니다.");
  const evidence = (input.evidence ?? []).filter((e) => e && (e.ref || e.note)).slice(0, 20).map((e) => ({ type: trimOrNull(e.type, 30), ref: trimOrNull(e.ref, 300), note: trimOrNull(e.note, 300) }));
  return call<DevTask>(
    "admin_dev_transition_task",
    { p_project: project, p_key: input.key, p_to: input.to, p_expected_version: input.expectedVersion, p_note: trimOrNull(input.note, 2000), p_evidence: evidence, p_reviewer: trimOrNull(input.reviewer, 60), p_idem: idem },
    asObj,
  );
}

export async function setDevDeploy(
  input: { key: string; deploy: Exclude<DeployStatus, "none">; version?: string | null; evidence?: string | null; expectedVersion: number },
  idem: string,
  project = DEV_PROJECT,
): Promise<Result<DevTask>> {
  if (!idemOk(idem)) return fail("VALIDATION", IDEM_MSG);
  if (!TASK_KEY_RE.test(input?.key ?? "") || !["local", "undeployed", "deployed"].includes(input.deploy)) return fail("VALIDATION", "배포 상태를 바꿀 수 없습니다.");
  return call<DevTask>(
    "admin_dev_set_deploy",
    { p_project: project, p_key: input.key, p_deploy: input.deploy, p_version: trimOrNull(input.version, 100), p_evidence: trimOrNull(input.evidence, 500), p_expected_version: input.expectedVersion, p_idem: idem },
    asObj,
  );
}

export interface DevRequestInput {
  kind: string;
  title: string;
  body?: string | null;
  taskKey?: string | null;
  targetRole?: string | null;
  scope?: string | null;
  execAction?: string | null;
  execTarget?: string | null;
  execPrecondition?: string | null;
  execVerifyAt?: string | null;
  docPath?: string | null;
  baseSha?: string | null;
  changes?: LineChange[] | null;
  nextCheck?: string | null;
}

export async function createDevRequest(input: DevRequestInput, idem: string, project = DEV_PROJECT): Promise<Result<DevRequest & { duplicate: boolean }>> {
  if (!idemOk(idem)) return fail("VALIDATION", IDEM_MSG);
  if (!isRequestKind(input?.kind)) return fail("VALIDATION", "요청 유형을 골라 주세요.");
  const title = trimOrNull(input.title, 200);
  if (!title) return fail("VALIDATION", "요청 제목을 입력해 주세요.");
  const req: Record<string, unknown> = { kind: input.kind, title };
  const lens: Array<[keyof DevRequestInput, number]> = [
    ["body", 4000], ["taskKey", 64], ["targetRole", 30], ["scope", 1000], ["execAction", 500], ["execTarget", 200],
    ["execPrecondition", 500], ["execVerifyAt", 300], ["docPath", 300], ["baseSha", 64], ["nextCheck", 500],
  ];
  for (const [k, max] of lens) {
    const v = trimOrNull(input[k], max);
    if (v) req[k] = v;
  }
  if (input.kind === "doc_revision") req.changes = input.changes ?? [];
  return call("admin_dev_create_request", { p_project: project, p_req: req, p_idem: idem }, asObj);
}

export async function decideDevRequest(
  input: { key: string; action: RequestAction; expectedVersion: number; note?: string | null; evidence?: string | null; commit?: string | null; appliedSha?: string | null; ranges?: Array<{ start: number; end: number }> },
  idem: string,
  project = DEV_PROJECT,
): Promise<Result<DevRequest>> {
  if (!idemOk(idem)) return fail("VALIDATION", IDEM_MSG);
  if (!REQUEST_KEY_RE.test(input?.key ?? "") || !(REQUEST_ACTIONS as readonly string[]).includes(input.action) || !Number.isInteger(input.expectedVersion)) {
    return fail("VALIDATION", "요청을 처리할 수 없습니다.");
  }
  const extra: Record<string, unknown> = {};
  if (input.commit) extra.commit = input.commit.trim().toLowerCase();
  if (input.appliedSha) extra.appliedSha = input.appliedSha.trim().toLowerCase();
  if (input.ranges) extra.ranges = input.ranges;
  return call<DevRequest>(
    "admin_dev_decide_request",
    { p_project: project, p_key: input.key, p_action: input.action, p_expected_version: input.expectedVersion, p_note: trimOrNull(input.note, 2000), p_evidence: trimOrNull(input.evidence, 1000), p_extra: extra, p_idem: idem },
    asObj,
  );
}

/** 최초 등록: 멤버가 0명인 프로젝트에 나를 master 로(없으면 새로 만든다). 전역 관리자만 */
export async function bootstrapDevProject(slug: string, name: string | null): Promise<Result<{ project: string; created: boolean; role: string }>> {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(slug)) return fail("VALIDATION", "프로젝트 ID는 영문 소문자·숫자·-로 1~40자입니다.");
  return call("admin_dev_bootstrap_project", { p_slug: slug, p_name: trimOrNull(name, 80) }, asObj);
}

/** 멤버 넣기·역할 바꾸기(role) / 빼기(role null). master 멤버만, 가입한 계정 이메일만 */
export async function setDevMember(email: string, role: string | null, project = DEV_PROJECT): Promise<Result<{ role: string | null; removed: boolean }>> {
  const e = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 254) return fail("VALIDATION", "이메일 주소 형식을 확인해 주세요.");
  if (role !== null && !/^[a-z][a-z0-9-]{0,29}$/.test(role)) return fail("VALIDATION", "역할을 골라 주세요.");
  return call("admin_dev_set_member", { p_project: project, p_email: e, p_role: role }, asObj);
}
