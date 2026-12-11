import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { clientHashOf, clientIpFrom } from "@/features/public-inquiries/server";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { withDownloadName } from "@/server/storage/download-name";
import { serviceSignedUrlMaker, type ServiceSignedUrl } from "@/server/supabase/service-storage";
import {
  isDocStatus,
  isItemKind,
  isMainStage,
  isProjectKind,
  isStage,
  PHONE_LAST4_RE,
  REF_CODE_RE,
  type DocStatus,
  type ItemKind,
  type MainStage,
  type ProjectKind,
  type Stage,
} from "./contract";

/**
 * CLIENT-PROGRESS-01 고객 진행 조회 서버 함수(고객 화면 /progress 가 부른다, migration 20261201004000).
 * - 접수번호 + 전화 뒤 4자리. 상담 접수와 같은 서명 키(PUBLIC_INQUIRY_SIGNING_KEY)로 서명하고, 접속자 구분값도 같은 방식(IP 원문은 DB 로 보내지 않음).
 * - DB 가 틀린 시도를 세어 잠근다(접수번호 10분 5회, 접속자 10분 10회). 틀린 이유는 구분하지 않는다.
 * - 고객 공개로 표시한 자료·기록만 돌아온다. 입력값(접수번호·전화)은 서버 기록에 남기지 않는다.
 * - 화면(Front)은 서버 동작에서 lookupProgressFromRequest(접수번호, 뒤4자리) 를 부른다.
 */

const signingKey = () => process.env.PUBLIC_INQUIRY_SIGNING_KEY?.trim() || "";

export function signProgressLookup(key: string, signedAt: number, nonce: string, clientHash: string, refCode: string, last4: string): string {
  return createHmac("sha256", key).update(`public_progress_lookup|${signedAt}|${nonce}|${clientHash}|${refCode}|${last4}`, "utf8").digest("hex");
}

export interface ProgressItem {
  id: string;
  kind: ItemKind;
  title: string;
  description: string | null;
  stage: MainStage | null;
  linkUrl: string | null;
  hasFile: boolean;
  fileName: string | null;
  docStatus: DocStatus | null;
  updatedAt: string;
}
export interface ProgressUpdate {
  id: string;
  stage: MainStage;
  title: string;
  body: string | null;
  createdAt: string;
  itemIds: string[];
}
export interface ProgressProject {
  id: string;
  kind: ProjectKind;
  title: string;
  stage: Stage;
  stageChangedAt: string;
  /** 단계별 마지막으로 들어간 때 */
  stageDates: Partial<Record<Stage, string>>;
  items: ProgressItem[];
  updates: ProgressUpdate[];
}
export type ProgressLookupResult =
  | { ok: true; refCode: string; companyName: string; receivedAt: string; projects: ProgressProject[] }
  | { ok: false; reason: "invalid" | "not_found" | "rate_limited" | "unavailable" | "error"; message: string };

export const LOOKUP_MSG = {
  invalid: "접수번호(ND-000000-XXXXXX)와 전화번호 뒤 4자리를 확인해 주세요.",
  not_found: "일치하는 신청을 찾지 못했습니다. 접수번호와 전화번호 뒤 4자리를 다시 확인해 주세요.",
  rate_limited: "여러 번 틀려서 잠시 조회를 막았습니다. 10분 뒤 다시 시도해 주세요.",
  unavailable: "지금은 진행 조회를 할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  error: "진행 상황을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
} as const;

const failed = (reason: Exclude<ProgressLookupResult, { ok: true }>["reason"]): ProgressLookupResult => ({ ok: false, reason, message: LOOKUP_MSG[reason] });
const str = (v: unknown) => (typeof v === "string" ? v : null);
const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>;

/** 입력 다듬기: 접수번호는 대문자·앞뒤 공백 제거, 전화는 숫자만 */
export function normalizeLookupInput(refCode: unknown, last4: unknown): { refCode: string; last4: string } | null {
  const r = String(refCode ?? "").trim().toUpperCase();
  const l = String(last4 ?? "").replace(/\D/g, "");
  return REF_CODE_RE.test(r) && PHONE_LAST4_RE.test(l) ? { refCode: r, last4: l } : null;
}

type RpcCaller = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> };

/** DB 진행 정보(projects) → 화면 형식. 접수번호 경로와 고객 계정 경로(FLOW-D)가 함께 쓴다 */
export function toProgressProjects(projects: unknown): ProgressProject[] {
  return arr(projects).map((p) => {
    const dates: Partial<Record<Stage, string>> = {};
    for (const [k, v] of Object.entries((p.stage_dates ?? {}) as Record<string, unknown>)) if (isStage(k) && typeof v === "string") dates[k] = v;
    return {
      id: String(p.id),
      kind: isProjectKind(p.kind) ? p.kind : "other",
      title: String(p.title ?? ""),
      stage: isStage(p.stage) ? p.stage : "received",
      stageChangedAt: String(p.stage_changed_at ?? ""),
      stageDates: dates,
      items: arr(p.items).map((i) => ({
        id: String(i.id),
        kind: isItemKind(i.kind) ? i.kind : "other",
        title: String(i.title ?? ""),
        description: str(i.description),
        stage: isMainStage(i.stage) ? i.stage : null,
        linkUrl: str(i.link_url),
        hasFile: i.has_file === true,
        fileName: str(i.file_name),
        docStatus: isDocStatus(i.doc_status) ? i.doc_status : null,
        updatedAt: String(i.updated_at ?? ""),
      })),
      updates: arr(p.updates).map((u) => ({
        id: String(u.id),
        stage: isMainStage(u.stage) ? u.stage : "received",
        title: String(u.title ?? ""),
        body: str(u.body),
        createdAt: String(u.created_at ?? ""),
        itemIds: (Array.isArray(u.item_ids) ? u.item_ids : []).map(String),
      })),
    };
  });
}

export async function lookupProgress(refCode: unknown, last4: unknown, meta: { ip: string; now?: number }): Promise<ProgressLookupResult> {
  const key = signingKey();
  if (!key) return failed("unavailable");
  const input = normalizeLookupInput(refCode, last4);
  if (!input) return failed("invalid");
  const clientHash = clientHashOf(key, meta.ip);
  const signedAt = meta.now ?? Date.now();
  const nonce = randomUUID();
  const sb = (await createSupabaseServerClient()) as unknown as RpcCaller;
  const { data, error } = await sb.rpc("public_lookup_progress", {
    p_ref_code: input.refCode,
    p_phone_last4: input.last4,
    p_client_hash: clientHash,
    p_signed_at: signedAt,
    p_nonce: nonce,
    p_signature: signProgressLookup(key, signedAt, nonce, clientHash, input.refCode, input.last4),
  });
  if (error) {
    const head = /^\s*([A-Z_]+):/.exec(error.message ?? "")?.[1] ?? "UNKNOWN";
    console.error("[lookupProgress]", error.code, head);
    return failed(head === "NOT_CONFIGURED" || head === "BAD_SIGNATURE" ? "unavailable" : "error");
  }
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.ok !== true) {
    if (d.error === "RATE_LIMITED") return failed("rate_limited");
    if (d.error === "INVALID") return failed("invalid");
    return failed("not_found");
  }
  return {
    ok: true,
    refCode: String(d.ref_code ?? input.refCode),
    companyName: String(d.company_name ?? ""),
    receivedAt: String(d.received_at ?? ""),
    projects: toProgressProjects(d.projects),
  };
}

// ─────────────────────────────────────────────
// P5 고객 파일 받기(migration 20261201005000)
// 접수번호+뒤4자리 확인 → DB 가 그 신청의 「고객 공개」 자료 하나에만 2분 받기 허가 → 이 서버가 (로그인 없는 고객 권한 그대로) 5분 서명 링크를 만든다.
// 저장소 읽기 정책이 허가를 보므로 비공개·다른 신청 자료는 링크를 만들 수 없다. 서비스 키를 쓰지 않는다.
// ─────────────────────────────────────────────
export const PROGRESS_FILE_LINK_SECONDS = 300;

export function signProgressFile(key: string, signedAt: number, nonce: string, clientHash: string, refCode: string, last4: string, itemId: string): string {
  return createHmac("sha256", key).update(`public_progress_file|${signedAt}|${nonce}|${clientHash}|${refCode}|${last4}|${itemId}`, "utf8").digest("hex");
}

export type ProgressFileLinkResult =
  | { ok: true; url: string; fileName: string; expiresIn: number }
  | { ok: false; reason: "invalid" | "not_found" | "rate_limited" | "unavailable" | "error"; message: string };

const FILE_MSG = {
  ...LOOKUP_MSG,
  not_found: "파일을 찾지 못했습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.",
  unavailable: "지금은 파일을 받을 수 없습니다. 나다움에 문의해 주세요.",
  error: "파일을 준비하지 못했습니다. 잠시 후 다시 시도해 주세요.",
} as const;
export const fileFailed = (reason: Exclude<ProgressFileLinkResult, { ok: true }>["reason"]): ProgressFileLinkResult => ({ ok: false, reason, message: FILE_MSG[reason] });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 7000 보안 수정(Tester msg_daed926bd026): 익명은 저장소를 전혀 못 읽는다. 링크는 서버 전용 연결(service-storage.ts)로만 만들고,
 * 그 연결은 주인님이 C05 예외를 허용해 CLIENT_PROGRESS_FILE_LINKS=on 일 때만 생긴다. 꺼져 있으면 DB 를 부르지 않고 「사용할 수 없음」.
 */
export async function progressFileLink(refCode: unknown, last4: unknown, itemId: unknown, meta: { ip: string; now?: number }): Promise<ProgressFileLinkResult> {
  const key = signingKey();
  if (!key) return fileFailed("unavailable");
  const sign = await serviceSignedUrlMaker();
  if (!sign) return fileFailed("unavailable");
  const input = normalizeLookupInput(refCode, last4);
  if (!input || typeof itemId !== "string" || !UUID_RE.test(itemId)) return fileFailed("invalid");
  const id = itemId.toLowerCase();
  const clientHash = clientHashOf(key, meta.ip);
  const signedAt = meta.now ?? Date.now();
  const nonce = randomUUID();
  const sb = (await createSupabaseServerClient()) as unknown as RpcCaller;
  const { data, error } = await sb.rpc("public_progress_file_grant", {
    p_ref_code: input.refCode,
    p_phone_last4: input.last4,
    p_item_id: id,
    p_client_hash: clientHash,
    p_signed_at: signedAt,
    p_nonce: nonce,
    p_signature: signProgressFile(key, signedAt, nonce, clientHash, input.refCode, input.last4, id),
  });
  if (error) {
    const head = /^\s*([A-Z_]+):/.exec(error.message ?? "")?.[1] ?? "UNKNOWN";
    console.error("[progressFileLink]", error.code, head);
    return fileFailed(head === "NOT_CONFIGURED" || head === "BAD_SIGNATURE" ? "unavailable" : "error");
  }
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.ok !== true) {
    if (d.error === "RATE_LIMITED") return fileFailed("rate_limited");
    if (d.error === "INVALID") return fileFailed("invalid");
    return fileFailed("not_found");
  }
  return fileLinkOf(sign, d);
}

/** DB 가 확인해 준 자료(storage_key·file_name)의 5분 링크. 접수번호 조회와 고객 계정(/my)이 같이 쓴다 */
export async function fileLinkOf(sign: ServiceSignedUrl, d: Record<string, unknown>): Promise<ProgressFileLinkResult> {
  const fileName = String(d.file_name ?? "file");
  const signed = await sign("client-progress", String(d.storage_key), PROGRESS_FILE_LINK_SECONDS);
  if (!signed) {
    console.error("[progressFileLink.sign]", "SIGN_FAILED");
    return fileFailed("error");
  }
  return { ok: true, url: withDownloadName(signed, fileName), fileName, expiresIn: PROGRESS_FILE_LINK_SECONDS };
}

/** 서버 동작용: 요청 머리글에서 IP 를 읽어 progressFileLink 를 부른다 */
export async function progressFileLinkFromRequest(refCode: unknown, last4: unknown, itemId: unknown): Promise<ProgressFileLinkResult> {
  return progressFileLink(refCode, last4, itemId, { ip: clientIpFrom(await headers()) });
}

/** 서버 동작용: 요청 머리글에서 IP 를 읽어 lookupProgress 를 부른다 */
export async function lookupProgressFromRequest(refCode: unknown, last4: unknown): Promise<ProgressLookupResult> {
  return lookupProgress(refCode, last4, { ip: clientIpFrom(await headers()) });
}
