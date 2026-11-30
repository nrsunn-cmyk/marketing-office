/**
 * DEV-DOCS-01 개발 문서 관리 계약(화면·서버 공용, 서버 전용 코드 없음).
 * 원본: migration 20261129002000_dev_docs.sql. 운영지침: .orca/drops/개발문서관리-운영지침.md
 */

export const DEV_PROJECT = "nadaum";

export const TASK_STATUSES = ["planned", "awaiting_approval", "in_progress", "in_review", "done", "blocked", "rejected"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  planned: "예정",
  awaiting_approval: "승인 대기",
  in_progress: "진행 중",
  in_review: "검수 대기",
  done: "완료",
  blocked: "차단",
  rejected: "반려",
};
export const isTaskStatus = (v: unknown): v is TaskStatus => typeof v === "string" && (TASK_STATUSES as readonly string[]).includes(v);

/** DB 허용 표(app.dev_task_transition_ok)와 같다. 화면 단추를 고를 때만 쓴다(판정은 DB) */
export const TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  planned: ["in_progress", "awaiting_approval", "blocked"],
  awaiting_approval: ["planned", "rejected"],
  in_progress: ["in_review", "blocked"],
  in_review: ["done", "in_progress", "blocked"],
  blocked: ["in_progress", "planned"],
  rejected: ["planned"],
  done: [],
};

export const DEPLOY_STATUSES = ["none", "local", "undeployed", "deployed"] as const;
export type DeployStatus = (typeof DEPLOY_STATUSES)[number];
export const DEPLOY_LABELS: Record<DeployStatus, string> = { none: "해당 없음", local: "로컬 완료", undeployed: "미배포", deployed: "배포 완료" };

export const REQUEST_KINDS = ["approval", "admin_exec", "doc_revision", "role_memo"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_KIND_LABELS: Record<RequestKind, string> = { approval: "승인", admin_exec: "관리자 직접 실행", doc_revision: "문서 수정안", role_memo: "역할 메모" };
export const isRequestKind = (v: unknown): v is RequestKind => typeof v === "string" && (REQUEST_KINDS as readonly string[]).includes(v);

export const REQUEST_STATUSES = ["open", "in_progress", "approved", "rejected", "done", "on_hold", "conflict"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  open: "대기",
  in_progress: "처리 중",
  approved: "승인됨",
  rejected: "반려",
  done: "처리 완료",
  on_hold: "보류",
  conflict: "충돌",
};
export const REQUEST_ACTIONS = ["start", "approve", "reject", "hold", "done", "conflict", "reopen"] as const;
export type RequestAction = (typeof REQUEST_ACTIONS)[number];
export const REQUEST_ACTION_LABELS: Record<RequestAction, string> = {
  start: "처리 시작",
  approve: "승인",
  reject: "반려",
  hold: "보류",
  done: "처리 완료",
  conflict: "충돌로 표시",
  reopen: "다시 열기",
};
/** DB(app.dev_decide_request) 규칙과 같은 화면용 단추 목록 */
export function requestActions(kind: RequestKind, status: RequestStatus): RequestAction[] {
  const a: RequestAction[] = [];
  if (kind === "admin_exec" && (status === "open" || status === "on_hold")) a.push("start");
  if (kind === "approval" && (status === "open" || status === "on_hold")) a.push("approve");
  if (kind !== "approval" && ["open", "in_progress", "on_hold"].includes(status)) a.push("done");
  if (kind === "doc_revision" && ["open", "in_progress", "on_hold"].includes(status)) a.push("conflict");
  if (["open", "in_progress", "on_hold", "conflict"].includes(status)) a.push("reject");
  if (["open", "in_progress", "conflict"].includes(status)) a.push("hold");
  if (["conflict", "on_hold", "rejected"].includes(status)) a.push("reopen");
  return a;
}

export const DOC_LAYERS = ["common", "domain", "program", "role"] as const;
export type DocLayer = (typeof DOC_LAYERS)[number];
export const DOC_LAYER_LABELS: Record<DocLayer, string> = { common: "공통", domain: "분야", program: "프로그램", role: "역할" };
export const isDocLayer = (v: unknown): v is DocLayer => typeof v === "string" && (DOC_LAYERS as readonly string[]).includes(v);

/** 관리자 메뉴 일곱 개(운영지침 「관리자 메뉴」 표 순서) */
export const DEV_TABS = [
  { href: "/admin/dev-docs", label: "한눈에 보기" },
  { href: "/admin/dev-docs/in-progress", label: "개발 진행 중" },
  { href: "/admin/dev-docs/done", label: "개발완료" },
  { href: "/admin/dev-docs/approvals", label: "개발승인 대기중" },
  { href: "/admin/dev-docs/planned", label: "개발 예정" },
  { href: "/admin/dev-docs/requests", label: "관리자 실행요청" },
  { href: "/admin/dev-docs/guides", label: "지침 관리" },
] as const;
export type DevTabHref = (typeof DEV_TABS)[number]["href"];
export type TaskTab = "in_progress" | "done" | "approvals" | "planned";

export interface Evidence {
  type?: string;
  ref?: string;
  note?: string;
}
export interface DevTask {
  id: string;
  key: string;
  title: string;
  program: string | null;
  category: string | null;
  role: string | null;
  session: string | null;
  plannedRole: string | null;
  status: TaskStatus;
  priority: number;
  dependsOn: string[];
  openDeps: string[];
  scopeFiles: string | null;
  scopeExec: string | null;
  acceptance: string | null;
  nextStep: string | null;
  blockedReason: string | null;
  resumeCondition: string | null;
  resultLinks: Evidence[];
  reviewer: string | null;
  completedAt: string | null;
  deployStatus: DeployStatus;
  deployVersion: string | null;
  deployEvidence: string | null;
  version: number;
  openRequests: number;
  createdAt: string;
  updatedAt: string;
}
export interface DevTaskEvent {
  kind: string;
  from: string | null;
  to: string | null;
  actor: string;
  note: string | null;
  evidence: Evidence[];
  at: string;
}
export interface DevRequest {
  id: string;
  key: string;
  taskKey: string | null;
  kind: RequestKind;
  title: string;
  body: string | null;
  requesterRole: string;
  targetRole: string | null;
  scope: string | null;
  execAction: string | null;
  execTarget: string | null;
  execPrecondition: string | null;
  execVerifyAt: string | null;
  docPath: string | null;
  baseSha: string | null;
  changes: LineChange[] | null;
  conflictRanges: LineRange[] | null;
  status: RequestStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  executedBy: string | null;
  executedAt: string | null;
  nextCheck: string | null;
  resultEvidence: string | null;
  appliedCommit: string | null;
  appliedSha: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface DevDocSummary {
  path: string;
  layer: DocLayer;
  title: string;
  program: string | null;
  role: string | null;
  ownerRole: string | null;
  appliesTo: string | null;
  sha256: string | null;
  sourceVersion: string | null;
  syncedAt: string | null;
  fetchError: string | null;
  fetchErrorAt: string | null;
  needsFill: boolean;
  openRevisions: number;
  /** DEV-DOCS-GUIDE-EDIT-02: 마지막으로 저장소 파일과 맞춘 판의 해시(sha256 과 다르면 웹 수정이 파일에 아직 안 감) */
  fileSha256: string | null;
  syncState: DocSyncState;
  webEditedAt: string | null;
}
export interface DevDoc extends Omit<DevDocSummary, "needsFill" | "openRevisions"> {
  content: string | null;
  fileSyncedAt: string | null;
  /** 양쪽이 바뀌어 반영하지 못한 파일 판의 해시(그 판 원문은 versions 에 source='file' 로 있다) */
  fileConflictSha: string | null;
  fileConflictAt: string | null;
  webEditedBy: string | null;
  versions: Array<{ sha256: string; sourceVersion: string | null; syncedAt: string; source: "file" | "web" }>;
  revisions: DevRequest[];
}

/**
 * DEV-DOCS-GUIDE-EDIT-02 지침 동기화 상태(DB app.dev_doc_sync_state 와 같다)
 * - in_sync: DB 원문 = 파일 / web_ahead: 웹 수정이 파일에 아직 안 감(CLI pull 대기)
 * - conflict: 웹과 파일이 둘 다 바뀜(덮어쓰지 않음) / empty: 원문 없음(읽기 실패 등)
 */
export const DOC_SYNC_STATES = ["in_sync", "web_ahead", "conflict", "empty"] as const;
export type DocSyncState = (typeof DOC_SYNC_STATES)[number];
export const DOC_SYNC_STATE_LABELS: Record<DocSyncState, string> = {
  in_sync: "파일과 같음",
  web_ahead: "웹 수정이 파일에 아직 안 감",
  conflict: "웹과 파일이 둘 다 바뀜",
  empty: "원문 없음",
};
/** 지침 원문 최대 글자 수(DB 와 같다) */
export const DOC_CONTENT_MAX = 200_000;
export interface DevOverview {
  project: { slug: string; name: string };
  counts: Partial<Record<TaskStatus, number>>;
  requestCounts: Partial<Record<RequestStatus, number>>;
  roles: Array<{ code: string; name: string; session: string | null; current: Array<{ key: string; title: string; status: TaskStatus; updatedAt: string }> | null; lastUpdatedAt: string | null }>;
  stale: Array<{ key: string; title: string; status: TaskStatus; role: string | null; updatedAt: string }>;
  openRequests: Array<{ key: string; title: string; kind: RequestKind; status: RequestStatus; targetRole: string | null; updatedAt: string }>;
  roleList: Array<{ code: string; name: string }>;
  programList: Array<{ code: string; name: string }>;
  myRole: string | null;
  members: Array<{ email: string; role: string; me: boolean; addedAt: string }>;
}

/** 수정안 한 덩어리: 기준 원문의 start~end 줄(1부터, end = start-1 이면 그 앞에 끼우기)을 text 로 바꾼다 */
export interface LineChange {
  start: number;
  end: number;
  text: string;
}
export interface LineRange {
  start: number;
  end: number;
}
