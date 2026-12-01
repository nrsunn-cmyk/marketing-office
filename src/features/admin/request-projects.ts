import "server-only";
import {
  isDocStatus,
  isItemKind,
  isMainStage,
  isProjectKind,
  isStage,
  LIMITS,
  type DocStatus,
  type ItemKind,
  type MainStage,
  type ProjectKind,
  type Stage,
  isUploadMime,
  UPLOAD_MAX_BYTES,
  uploadExtensionOk,
} from "@/features/client-progress/contract";
import { fail, ok, type Result } from "@/server/result";
import { withDownloadName } from "@/server/storage/download-name";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * CLIENT-PROGRESS-01 P2 관리자 「신청 프로젝트」(migration 20261201004000).
 * - 관리자가 아니면 NOT_FOUND(화면이 있다는 것을 알리지 않는다). 서버 기록에는 오류 코드만.
 * - 판 번호(revision)가 다르면 CONFLICT: 다른 관리자가 먼저 고친 것.
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const rpcClient = async () => (await createSupabaseServerClient()) as unknown as Rpc;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

function dbFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  const v = /^\s*VALIDATION:\s*(?:[a-z_]+:\s*)?(.+)$/s.exec(m);
  if (v && /[가-힣]/.test(v[1]!)) return fail("VALIDATION", v[1]!.trim().replace(/([^.])$/, "$1."));
  if (/^\s*CONFLICT:/.test(m)) return fail("CONFLICT", "다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요.");
  if (/^\s*NOT_FOUND:/.test(m)) return fail("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

const str = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);

export interface RequestProject {
  id: string;
  inquiryId: string;
  refCode: string;
  companyName: string;
  kind: ProjectKind;
  title: string;
  stage: Stage;
  stageChangedAt: string;
  revision: number;
  updatedAt: string;
  docsTotal: number;
  docsReceived: number;
  itemsTotal: number;
  /** 진행 중인데 3일 넘게 단계가 그대로(목록에서만 채움) */
  stale: boolean;
}

function toProject(r: Record<string, unknown>): RequestProject {
  return {
    id: String(r.id),
    inquiryId: String(r.inquiry_id),
    refCode: String(r.ref_code ?? ""),
    companyName: String(r.company_name ?? ""),
    kind: isProjectKind(r.kind) ? r.kind : "other",
    title: String(r.title ?? ""),
    stage: isStage(r.stage) ? r.stage : "received",
    stageChangedAt: String(r.stage_changed_at ?? ""),
    revision: num(r.revision),
    updatedAt: String(r.updated_at ?? ""),
    docsTotal: num(r.docs_total),
    docsReceived: num(r.docs_received),
    itemsTotal: num(r.items_total),
    stale: r.stale === true,
  };
}

export interface RequestProjectList {
  items: RequestProject[];
  counts: Partial<Record<Stage, number>>;
  stale: number;
}

export async function listRequestProjects(
  filter: { stage?: Stage | null; kind?: ProjectKind | null; inquiryId?: string | null; limit?: number; query?: string | null } = {},
): Promise<Result<RequestProjectList>> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_list_request_projects", {
    p_stage: filter.stage ?? null,
    p_kind: filter.kind ?? null,
    p_inquiry_id: isUuid(filter.inquiryId) ? filter.inquiryId : null,
    p_limit: filter.limit ?? 300,
    p_query: (filter.query ?? "").trim().slice(0, 80) || null,
  });
  if (error) return dbFail("listRequestProjects", error);
  const d = (data ?? {}) as Record<string, unknown>;
  const counts: Partial<Record<Stage, number>> = {};
  for (const [k, v] of Object.entries((d.counts ?? {}) as Record<string, unknown>)) if (isStage(k)) counts[k] = num(v);
  return ok({ items: ((Array.isArray(d.items) ? d.items : []) as Array<Record<string, unknown>>).map(toProject), counts, stale: num(d.stale) });
}

export interface StageLogEntry {
  fromStage: Stage | null;
  toStage: Stage;
  note: string | null;
  changedAt: string;
  /** 바꾼 관리자(접수 자동 기록은 null) */
  changedByEmail: string | null;
}
export interface ProjectItem {
  id: string;
  kind: ItemKind;
  title: string;
  description: string | null;
  stage: MainStage | null;
  linkUrl: string | null;
  hasFile: boolean;
  fileName: string | null;
  fileBytes: number | null;
  docStatus: DocStatus | null;
  clientVisible: boolean;
  hidden: boolean;
  revision: number;
  updatedAt: string;
}
export interface ProjectUpdate {
  id: string;
  stage: MainStage;
  title: string;
  body: string | null;
  itemIds: string[];
  clientVisible: boolean;
  hidden: boolean;
  revision: number;
  createdAt: string;
}
export interface RequestProjectDetail extends RequestProject {
  stageLog: StageLogEntry[];
  items: ProjectItem[];
  updates: ProjectUpdate[];
  hiddenItems: number;
  hiddenUpdates: number;
}

export async function getRequestProject(id: string, opts: { includeHidden?: boolean } = {}): Promise<Result<RequestProjectDetail>> {
  if (!isUuid(id)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_get_request_project", { p_id: id, p_include_hidden: opts.includeHidden === true });
  if (error) return dbFail("getRequestProject", error);
  const d = (data ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>;
  return ok({
    ...toProject(d),
    stageLog: arr(d.stage_log).map((l) => ({
      fromStage: isStage(l.from_stage) ? l.from_stage : null,
      toStage: isStage(l.to_stage) ? l.to_stage : "received",
      note: str(l.note),
      changedAt: String(l.changed_at ?? ""),
      changedByEmail: str(l.changed_by_email),
    })),
    items: arr(d.items).map((i) => ({
      id: String(i.id),
      kind: isItemKind(i.kind) ? i.kind : "other",
      title: String(i.title ?? ""),
      description: str(i.description),
      stage: isMainStage(i.stage) ? i.stage : null,
      linkUrl: str(i.link_url),
      hasFile: i.has_file === true,
      fileName: str(i.file_name),
      fileBytes: i.file_bytes == null ? null : num(i.file_bytes),
      docStatus: isDocStatus(i.doc_status) ? i.doc_status : null,
      clientVisible: i.client_visible === true,
      hidden: i.hidden === true,
      revision: num(i.revision),
      updatedAt: String(i.updated_at ?? ""),
    })),
    updates: arr(d.updates).map((u) => ({
      id: String(u.id),
      stage: isMainStage(u.stage) ? u.stage : "received",
      title: String(u.title ?? ""),
      body: str(u.body),
      itemIds: (Array.isArray(u.item_ids) ? u.item_ids : []).map(String),
      clientVisible: u.client_visible === true,
      hidden: u.hidden === true,
      revision: num(u.revision),
      createdAt: String(u.created_at ?? ""),
    })),
    hiddenItems: num(d.hidden_items),
    hiddenUpdates: num(d.hidden_updates),
  });
}

const tooLong = (s: string, max: number) => [...s].length > max;

/** 프로젝트 더하기(id 없음)·이름·종류 고치기 */
export async function saveRequestProject(input: { id?: string | null; inquiryId?: string | null; kind: string; title: string; revision?: number | null }): Promise<Result<RequestProject>> {
  const title = input.title.trim();
  if (!isProjectKind(input.kind)) return fail("VALIDATION", "프로젝트 종류를 골라 주세요.");
  if (!title || tooLong(title, LIMITS.projectTitle)) return fail("VALIDATION", `프로젝트 이름은 1~${LIMITS.projectTitle}자로 입력해 주세요.`);
  if (input.id ? !isUuid(input.id) : !isUuid(input.inquiryId)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_save_request_project", {
    p_id: input.id ?? null,
    p_inquiry_id: input.id ? null : input.inquiryId,
    p_kind: input.kind,
    p_title: title,
    p_expected_revision: input.revision ?? null,
  });
  if (error) return dbFail("saveRequestProject", error);
  return ok(toProject((data ?? {}) as Record<string, unknown>));
}

/** 현재 단계 등록·수정(앞뒤 어느 단계로든) */
export async function setRequestProjectStage(input: { id: string; stage: string; note?: string; revision: number }): Promise<Result<RequestProject>> {
  const note = (input.note ?? "").trim();
  if (!isStage(input.stage)) return fail("VALIDATION", "단계를 골라 주세요.");
  if (tooLong(note, LIMITS.stageNote)) return fail("VALIDATION", `메모는 ${LIMITS.stageNote}자까지입니다.`);
  if (!isUuid(input.id)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_set_request_project_stage", { p_id: input.id, p_stage: input.stage, p_note: note || null, p_expected_revision: input.revision });
  if (error) return dbFail("setRequestProjectStage", error);
  return ok(toProject((data ?? {}) as Record<string, unknown>));
}

/** 자료함 저장(itemId 없으면 새로) */
export async function saveProjectItem(input: {
  projectId: string;
  itemId?: string | null;
  kind: string;
  title: string;
  description?: string;
  stage?: string;
  linkUrl?: string;
  docStatus?: string;
  clientVisible: boolean;
  revision?: number | null;
}): Promise<Result<{ id: string }>> {
  const title = input.title.trim();
  const description = (input.description ?? "").trim();
  const linkUrl = (input.linkUrl ?? "").trim();
  if (!isItemKind(input.kind)) return fail("VALIDATION", "자료 종류를 골라 주세요.");
  if (!title || tooLong(title, LIMITS.itemTitle)) return fail("VALIDATION", `자료 이름은 1~${LIMITS.itemTitle}자로 입력해 주세요.`);
  if (tooLong(description, LIMITS.itemDescription)) return fail("VALIDATION", `설명은 ${LIMITS.itemDescription}자까지입니다.`);
  if (linkUrl && (!/^https:\/\/\S+$/i.test(linkUrl) || linkUrl.length > LIMITS.linkUrl)) return fail("VALIDATION", "링크는 https:// 로 시작하는 주소로 입력해 주세요.");
  if (input.stage && !isMainStage(input.stage)) return fail("VALIDATION", "단계를 골라 주세요.");
  if (input.docStatus && !isDocStatus(input.docStatus)) return fail("VALIDATION", "문서 상태를 골라 주세요.");
  if (!isUuid(input.projectId) || (input.itemId && !isUuid(input.itemId))) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_save_request_project_item", {
    p_project_id: input.projectId,
    p_item_id: input.itemId ?? null,
    p_data: {
      kind: input.kind,
      title,
      description: description || null,
      stage: input.stage || null,
      link_url: linkUrl || null,
      doc_status: input.kind === "required_doc" ? input.docStatus || "requested" : null,
      client_visible: input.clientVisible,
    },
    p_expected_revision: input.revision ?? null,
  });
  if (error) return dbFail("saveProjectItem", error);
  return ok({ id: String((data as Record<string, unknown> | null)?.id ?? "") });
}

/** 중간 결과 기록 저장(updateId 없으면 새로) */
export async function saveProjectUpdate(input: {
  projectId: string;
  updateId?: string | null;
  stage: string;
  title: string;
  body?: string;
  itemIds: string[];
  clientVisible: boolean;
  revision?: number | null;
}): Promise<Result<{ id: string }>> {
  const title = input.title.trim();
  const body = (input.body ?? "").trim();
  const itemIds = [...new Set(input.itemIds)];
  if (!isMainStage(input.stage)) return fail("VALIDATION", "단계를 골라 주세요.");
  if (!title || tooLong(title, LIMITS.updateTitle)) return fail("VALIDATION", `제목은 1~${LIMITS.updateTitle}자로 입력해 주세요.`);
  if (tooLong(body, LIMITS.updateBody)) return fail("VALIDATION", `내용은 ${LIMITS.updateBody}자까지입니다.`);
  if (itemIds.length > LIMITS.updateItems) return fail("VALIDATION", `붙일 수 있는 자료는 ${LIMITS.updateItems}개까지입니다.`);
  if (!isUuid(input.projectId) || (input.updateId && !isUuid(input.updateId)) || !itemIds.every(isUuid)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_save_request_project_update", {
    p_project_id: input.projectId,
    p_update_id: input.updateId ?? null,
    p_data: { stage: input.stage, title, body: body || null, item_ids: itemIds, client_visible: input.clientVisible },
    p_expected_revision: input.revision ?? null,
  });
  if (error) return dbFail("saveProjectUpdate", error);
  return ok({ id: String((data as Record<string, unknown> | null)?.id ?? "") });
}

/** 숨김 해제(고객 공개는 꺼진 채로 돌아온다) */
export async function unhideProjectRecord(input: { type: string; id: string; revision: number }): Promise<Result<null>> {
  if ((input.type !== "item" && input.type !== "update") || !isUuid(input.id)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await rpcClient();
  const { error } = await sb.rpc("admin_unhide_request_project_record", { p_type: input.type, p_id: input.id, p_expected_revision: input.revision });
  if (error) return dbFail("unhideProjectRecord", error);
  return ok(null);
}

/** 탭 배지: 진행 중 프로젝트 수(열람 기록 없음). 못 읽으면 null(배지만 숨김) */
export async function requestProjectOpenCount(): Promise<number | null> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_request_project_open_count");
  if (error) return null;
  return typeof data === "number" ? data : Number(data ?? 0) || 0;
}

/** 자료·기록 숨기기(고객에게도 안 보인다) */
export async function hideProjectRecord(input: { type: string; id: string; revision: number }): Promise<Result<null>> {
  if ((input.type !== "item" && input.type !== "update") || !isUuid(input.id)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await rpcClient();
  const { error } = await sb.rpc("admin_hide_request_project_record", { p_type: input.type, p_id: input.id, p_expected_revision: input.revision });
  if (error) return dbFail("hideProjectRecord", error);
  return ok(null);
}

// ─────────────────────────────────────────────
// P5 자료함 파일(migration 20261201005000). 버킷 client-progress(비공개, 50MB)
// 올리기: ① beginItemUpload(예약 + 서명 올리기 토큰) → 브라우저 uploadToSignedUrl(path, token, file) → ② finishItemUpload(확정)
// ─────────────────────────────────────────────
export const PROGRESS_BUCKET = "client-progress";
const SIGNED_URL_SECONDS = 60;
type Storage = {
  storage: {
    from: (b: string) => {
      createSignedUploadUrl: (path: string) => Promise<{ data: { token: string; path: string } | null; error: { message: string } | null }>;
      createSignedUrl: (path: string, sec: number, opt?: { download?: boolean | string }) => Promise<{ data: { signedUrl: string } | null; error: { message: string } | null }>;
      remove: (paths: string[]) => Promise<{ data: unknown; error: { message: string } | null }>;
    };
  };
};
const storageClient = async () => (await createSupabaseServerClient()) as unknown as Rpc & Storage;

export async function beginItemUpload(input: { itemId: string; fileName: string; mime: string; size: number }): Promise<Result<{ uploadId: string; path: string; token: string; expiresAt: string }>> {
  const name = (input.fileName ?? "").trim();
  if (!isUuid(input.itemId)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  // 경로 구분자(/ \)와 제어 문자(코드 0~31)는 받지 않는다(DB 도 같은 검사)
  if (!name || [...name].length > 200 || /[/\\\x00-\x1f]/.test(name)) return fail("VALIDATION", "파일 이름을 확인해 주세요(200자 이하).");
  if (!isUploadMime(input.mime)) return fail("VALIDATION", "올릴 수 없는 파일 형식입니다.");
  if (!uploadExtensionOk(input.mime, name)) return fail("VALIDATION", "파일 이름의 확장자가 형식과 맞지 않습니다.");
  if (!Number.isInteger(input.size) || input.size < 1 || input.size > UPLOAD_MAX_BYTES) return fail("VALIDATION", "파일은 50MB 이하만 올릴 수 있습니다.");
  const sb = await storageClient();
  const { data, error } = await sb.rpc("admin_begin_project_item_upload", { p_item_id: input.itemId, p_file_name: name, p_mime: input.mime, p_size: input.size });
  if (error) return dbFail("beginItemUpload", error);
  const d = (data ?? {}) as Record<string, unknown>;
  const path = String(d.storage_key ?? "");
  // 서명 올리기 주소는 저장소 넣기 정책(진행 중인 내 예약 경로만)을 통과해야 만들어진다
  const s = await sb.storage.from(PROGRESS_BUCKET).createSignedUploadUrl(path);
  if (s.error || !s.data) {
    console.error("[beginItemUpload.sign]", s.error?.message ? "SIGN_FAILED" : "EMPTY");
    return fail("ERROR", "올리기를 준비하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  return ok({ uploadId: String(d.upload_id), path, token: s.data.token, expiresAt: String(d.expires_at ?? "") });
}

export async function finishItemUpload(input: { uploadId: string; sha256?: string | null; revision: number }): Promise<Result<{ id: string; revision: number }>> {
  const sha = (input.sha256 ?? "").toLowerCase();
  if (!isUuid(input.uploadId)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  if (sha && !/^[0-9a-f]{64}$/.test(sha)) return fail("VALIDATION", "파일 확인 값 형식이 틀립니다.");
  const sb = await storageClient();
  const { data, error } = await sb.rpc("admin_finish_project_item_upload", { p_upload_id: input.uploadId, p_sha256: sha || null, p_expected_revision: input.revision });
  if (error) return dbFail("finishItemUpload", error);
  const d = (data ?? {}) as Record<string, unknown>;
  // 바뀐 옛 파일은 지울 파일 목록에 들어갔다. 바로 정리해 둔다(실패해도 다음 정리 때 지운다)
  await purgeProgressFileTrash().catch(() => undefined);
  return ok({ id: String(d.id), revision: num(d.revision) });
}

export async function removeItemFile(input: { itemId: string; revision: number }): Promise<Result<null>> {
  if (!isUuid(input.itemId)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await storageClient();
  const { error } = await sb.rpc("admin_remove_project_item_file", { p_item_id: input.itemId, p_expected_revision: input.revision });
  if (error) return dbFail("removeItemFile", error);
  await purgeProgressFileTrash().catch(() => undefined);
  return ok(null);
}

/** 관리자 받기: 60초 서명 링크(늘 내려받기, 한글 이름 그대로) */
export async function adminItemFileUrl(itemId: string): Promise<Result<{ url: string }>> {
  if (!isUuid(itemId)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await storageClient();
  const { data, error } = await sb.rpc("admin_project_item_file", { p_item_id: itemId });
  if (error) return dbFail("adminItemFileUrl", error);
  const d = (data ?? {}) as Record<string, unknown>;
  const s = await sb.storage.from(PROGRESS_BUCKET).createSignedUrl(String(d.storage_key), SIGNED_URL_SECONDS, { download: true });
  if (s.error || !s.data) {
    console.error("[adminItemFileUrl.sign]", "SIGN_FAILED");
    return fail("ERROR", "파일 주소를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  return ok({ url: withDownloadName(s.data.signedUrl, String(d.file_name ?? "file")) });
}

/** 지울 파일 정리: 저장소에서 지운 뒤 DB 에 확인(저장소에 남은 것은 DB 가 확인하지 않는다). 지운 개수 */
export async function purgeProgressFileTrash(): Promise<Result<number>> {
  const sb = await storageClient();
  const l = await sb.rpc("admin_list_progress_file_trash", { p_limit: 100 });
  if (l.error) return dbFail("purgeProgressFileTrash", l.error);
  const keys = (Array.isArray(l.data) ? l.data : []).map(String);
  if (keys.length === 0) return ok(0);
  const r = await sb.storage.from(PROGRESS_BUCKET).remove(keys);
  if (r.error) console.error("[purgeProgressFileTrash.remove]", "REMOVE_FAILED");
  const c = await sb.rpc("admin_confirm_progress_file_trash", { p_keys: keys });
  if (c.error) return dbFail("purgeProgressFileTrash", c.error);
  return ok(num(c.data));
}
