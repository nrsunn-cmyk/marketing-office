import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { normalizeLookupInput } from "@/features/client-progress/server";
import { clientHashOf, clientIpFrom } from "@/features/public-inquiries/server";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseAnonClient, createSupabaseServerClient } from "@/server/supabase/server";
import { isCaseCategory, isCaseScope, scopeSig, type CaseCategory, type CaseScope, type CaseStatus, type PublicCase } from "./contract";

/**
 * FLOW-B-IMPL-01 공개 사례 서버 함수(migration 20261210003000).
 * - 공개 읽기(홈 레일·/works): 쿠키 없는 익명 클라이언트, 4초 넘으면 끊고 실패를 돌려준다 → 화면은 콘셉트만 보여 준다.
 * - 관리자: 관리자가 아니면 NOT_FOUND. 내림·사진 교체 뒤 DB 가 돌려준 키를 저장소에서 지운다(기록 먼저, 파일 나중).
 * - 고객(진행 조회 화면): 접수번호 + 전화 끝 4자리, 진행 조회와 같은 서명 키·접속 구분 값. 입력값은 서버 기록에 남기지 않는다.
 */

const BUCKET = "public-cases";
const PUBLIC_WAIT_MS = 4000;
type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
type Storage = { storage: { from: (b: string) => { remove: (keys: string[]) => PromiseLike<{ error: { message: string } | null }> } } };
const str = (v: unknown) => (typeof v === "string" ? v : null);
const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>;
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 공개 버킷 키 → 주소 */
export function publicCaseImageUrl(key: string): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
  return `${base}/storage/v1/object/public/${BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export function toPublicCase(d: Record<string, unknown>): PublicCase | null {
  if (typeof d.slug !== "string" || !isCaseCategory(d.category)) return null;
  const cover = str(d.cover_key);
  return {
    slug: d.slug,
    category: d.category,
    title: String(d.title ?? ""),
    tagline: String(d.tagline ?? ""),
    summary: String(d.summary ?? ""),
    industry: str(d.industry),
    period: str(d.period),
    deliverables: strs(d.deliverables),
    liveUrl: str(d.live_url),
    presetServices: strs(d.preset_services),
    presetOther: str(d.preset_other),
    coverUrl: cover ? publicCaseImageUrl(cover) : null,
    coverAlt: str(d.cover_alt),
    gallery: arr(d.gallery).flatMap((g) => (typeof g.key === "string" && typeof g.alt === "string" ? [{ url: publicCaseImageUrl(g.key), alt: g.alt }] : [])),
    publishedAt: str(d.published_at),
  };
}

// ─────────────── 공개 읽기 ───────────────

/** 공개 사례 목록(최대 48). 실패·시간 초과면 ok:false → 화면은 콘셉트만 */
export async function listPublicCases(opts: { category?: CaseCategory; limit?: number } = {}): Promise<Result<PublicCase[]>> {
  const sb = (await createSupabaseAnonClient({ timeoutMs: PUBLIC_WAIT_MS })) as unknown as Rpc;
  const { data, error } = await sb.rpc("public_list_cases", { p_category: opts.category ?? null, p_limit: opts.limit ?? 24 });
  if (error) {
    console.error("[listPublicCases]", error.code ?? "UNKNOWN");
    return fail("ERROR", "공개 사례를 불러오지 못했습니다.");
  }
  return ok(arr(data).flatMap((d) => toPublicCase(d) ?? []));
}

/** 공개 사례 1건. 없거나 내려갔으면 data:null(화면은 404) */
export async function getPublicCase(slug: string): Promise<Result<PublicCase | null>> {
  if (typeof slug !== "string" || slug.length > 60) return ok(null);
  const sb = (await createSupabaseAnonClient({ timeoutMs: PUBLIC_WAIT_MS })) as unknown as Rpc;
  const { data, error } = await sb.rpc("public_get_case", { p_slug: slug });
  if (error) {
    console.error("[getPublicCase]", error.code ?? "UNKNOWN");
    return fail("ERROR", "공개 사례를 불러오지 못했습니다.");
  }
  return ok(data && typeof data === "object" ? toPublicCase(data as Record<string, unknown>) : null);
}

// ─────────────── 관리자 ───────────────

export interface AdminCase extends PublicCase {
  id: string;
  projectId: string | null;
  status: CaseStatus;
  sortOrder: number;
  revision: number;
  coverKey: string | null;
  galleryKeys: { key: string; alt: string }[];
  hasValidConsent: boolean;
  updatedAt: string;
}
export interface AdminCaseDetail extends AdminCase {
  consents: { id: string; method: "client_self" | "admin_recorded"; scope: CaseScope; previewRevision: number; evidence: string | null; consentedAt: string; withdrawnAt: string | null; withdrawActor: string | null }[];
  requests: { id: string; status: string; requestedScope: CaseScope; previewRevision: number; requestedAt: string; expiresAt: string; answeredAt: string | null }[];
  log: { action: string; actor: string; fromStatus: string | null; toStatus: string | null; note: string | null; at: string }[];
}
export interface CaseInput {
  slug: string;
  projectId: string | null;
  category: CaseCategory;
  title: string;
  tagline: string;
  summary: string;
  industry?: string | null;
  period?: string | null;
  deliverables?: string[];
  liveUrl?: string | null;
  presetServices?: string[];
  presetOther?: string | null;
  sortOrder?: number;
  coverKey?: string | null;
  coverAlt?: string | null;
  gallery?: { key: string; alt: string }[];
}

function adminFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  const h = /^\s*(VALIDATION|NO_CONSENT|INVALID_TRANSITION):\s*(?:[a-z_]+:\s*)?(.+)$/s.exec(m);
  if (h && /[가-힣]/.test(h[2]!)) return fail(h[1] === "INVALID_TRANSITION" ? "INVALID_TRANSITION" : "VALIDATION", h[2]!.trim().replace(/([^.])$/, "$1."));
  if (/^\s*CONFLICT:/.test(m)) return fail("CONFLICT", "다른 관리자가 먼저 고쳤습니다. 새로 고친 뒤 다시 시도해 주세요.");
  if (/^\s*NOT_FOUND:/.test(m)) return fail("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

function toAdminCase(d: Record<string, unknown>): AdminCase | null {
  const base = toPublicCase(d);
  if (!base || typeof d.id !== "string") return null;
  return {
    ...base,
    id: d.id,
    projectId: str(d.project_id),
    status: (["draft", "published", "withdrawn"].includes(String(d.status)) ? d.status : "draft") as CaseStatus,
    sortOrder: Number(d.sort_order ?? 0),
    revision: Number(d.revision ?? 1),
    coverKey: str(d.cover_key),
    galleryKeys: arr(d.gallery).flatMap((g) => (typeof g.key === "string" && typeof g.alt === "string" ? [{ key: g.key, alt: g.alt }] : [])),
    hasValidConsent: d.has_valid_consent === true,
    updatedAt: String(d.updated_at ?? ""),
  };
}

/** DB 가 돌려준 「더 쓰지 않는 사진 키」를 저장소에서 지운다. 실패해도 기록은 이미 맞으니 서버 기록만 남긴다 */
async function removeKeys(sb: unknown, keys: unknown): Promise<void> {
  const list = strs(keys);
  if (!list.length) return;
  const { error } = await (sb as Storage).storage.from(BUCKET).remove(list);
  if (error) console.error("[showcase.removeKeys]", list.length);
}

async function adminRpc(fn: string, args: Record<string, unknown>) {
  const sb = await createSupabaseServerClient();
  const r = await (sb as unknown as Rpc).rpc(fn, args);
  return { sb, ...r };
}

/** 어느 사례에도 쓰이지 않는 공개 사진 정리(고객 철회로 내려간 사진 포함). 관리자 목록을 열 때 같이 돈다 */
export async function adminCleanupCaseImages(): Promise<number> {
  const { sb, data, error } = await adminRpc("admin_orphan_case_images", {});
  if (error) {
    console.error("[adminCleanupCaseImages]", error.code ?? "UNKNOWN");
    return 0;
  }
  await removeKeys(sb, data);
  return strs(data).length;
}

export async function adminListCases(): Promise<Result<AdminCase[]>> {
  const { data, error } = await adminRpc("admin_list_public_cases", {});
  if (error) return adminFail("adminListCases", error);
  await adminCleanupCaseImages();
  return ok(arr(data).flatMap((d) => toAdminCase(d) ?? []));
}

export async function adminGetCase(id: string): Promise<Result<AdminCaseDetail>> {
  if (!UUID.test(id)) return fail("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
  const { data, error } = await adminRpc("admin_get_public_case", { p_id: id });
  if (error) return adminFail("adminGetCase", error);
  const d = (data ?? {}) as Record<string, unknown>;
  const c = toAdminCase(d);
  if (!c) return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  return ok({
    ...c,
    consents: arr(d.consents).map((k) => ({
      id: String(k.id), method: k.method === "admin_recorded" ? "admin_recorded" : "client_self", scope: k.scope as CaseScope,
      previewRevision: Number(k.preview_revision), evidence: str(k.evidence), consentedAt: String(k.consented_at), withdrawnAt: str(k.withdrawn_at), withdrawActor: str(k.withdraw_actor),
    })),
    requests: arr(d.requests).map((r) => ({
      id: String(r.id), status: String(r.status), requestedScope: r.requested_scope as CaseScope, previewRevision: Number(r.preview_revision),
      requestedAt: String(r.requested_at), expiresAt: String(r.expires_at), answeredAt: str(r.answered_at),
    })),
    log: arr(d.log).map((l) => ({ action: String(l.action), actor: String(l.actor), fromStatus: str(l.from_status), toStatus: str(l.to_status), note: str(l.note), at: String(l.at) })),
  });
}

/** 만들기(id null)·고치기. 고치면 판이 올라 예전 동의로는 공개할 수 없다 */
export async function adminSaveCase(id: string | null, expectedRevision: number | null, input: CaseInput): Promise<Result<AdminCase>> {
  const body = {
    slug: input.slug, project_id: input.projectId, category: input.category, title: input.title, tagline: input.tagline, summary: input.summary,
    industry: input.industry ?? null, period: input.period ?? null, deliverables: input.deliverables ?? [], live_url: input.liveUrl ?? null,
    preset_services: input.presetServices ?? [], preset_other: input.presetOther ?? null, sort_order: input.sortOrder ?? 0,
    cover_key: input.coverKey ?? null, cover_alt: input.coverAlt ?? null, gallery: input.gallery ?? [],
  };
  const { sb, data, error } = await adminRpc("admin_save_public_case", { p_id: id, p_expected_revision: expectedRevision, p_case: body });
  if (error) return adminFail("adminSaveCase", error);
  const d = (data ?? {}) as Record<string, unknown>;
  await removeKeys(sb, d.remove_keys);
  const c = toAdminCase(d);
  return c ? ok(c) : fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

export async function adminRequestConsent(caseId: string, scope: CaseScope): Promise<Result<{ requestId: string }>> {
  if (!isCaseScope(scope)) return fail("VALIDATION", "공개 범위를 골라 주세요.");
  const { data, error } = await adminRpc("admin_request_case_consent", { p_case_id: caseId, p_scope: scope });
  if (error) return adminFail("adminRequestConsent", error);
  return ok({ requestId: String((data as Record<string, unknown>)?.request_id) });
}

export async function adminRecordConsent(caseId: string, scope: CaseScope, evidence: string): Promise<Result<{ consentId: string }>> {
  if (!isCaseScope(scope)) return fail("VALIDATION", "공개 범위를 골라 주세요.");
  const { data, error } = await adminRpc("admin_record_case_consent", { p_case_id: caseId, p_scope: scope, p_evidence: evidence });
  if (error) return adminFail("adminRecordConsent", error);
  return ok({ consentId: String((data as Record<string, unknown>)?.consent_id) });
}

export async function adminWithdrawConsent(consentId: string, note: string | null): Promise<Result<{ takenDown: boolean }>> {
  const { sb, data, error } = await adminRpc("admin_withdraw_case_consent", { p_consent_id: consentId, p_note: note });
  if (error) return adminFail("adminWithdrawConsent", error);
  const keys = (data as Record<string, unknown>)?.remove_keys;
  await removeKeys(sb, keys);
  return ok({ takenDown: strs(keys).length > 0 });
}

export async function adminPublishCase(id: string, expectedRevision: number): Promise<Result<AdminCase>> {
  const { data, error } = await adminRpc("admin_publish_public_case", { p_id: id, p_expected_revision: expectedRevision });
  if (error) return adminFail("adminPublishCase", error);
  const c = toAdminCase((data ?? {}) as Record<string, unknown>);
  return c ? ok(c) : fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}

export async function adminWithdrawCase(id: string, note: string | null): Promise<Result<null>> {
  const { sb, data, error } = await adminRpc("admin_withdraw_public_case", { p_id: id, p_note: note });
  if (error) return adminFail("adminWithdrawCase", error);
  await removeKeys(sb, (data as Record<string, unknown>)?.remove_keys);
  return ok(null);
}

// ─────────────── 고객(진행 조회 화면) ───────────────

const signingKey = () => process.env.PUBLIC_INQUIRY_SIGNING_KEY?.trim() || "";
export const signCaseCall = (key: string, msg: string) => createHmac("sha256", key).update(msg, "utf8").digest("hex");

export type ClientCaseFail = { ok: false; reason: "invalid" | "not_found" | "rate_limited" | "expired" | "stale_text" | "unavailable" | "error"; message: string };
export const CLIENT_CASE_MSG: Record<ClientCaseFail["reason"], string> = {
  invalid: "접수번호와 전화번호 뒤 4자리, 공개 범위를 확인해 주세요.",
  not_found: "요청을 찾지 못했습니다. 화면을 새로 고쳐 주세요.",
  rate_limited: "여러 번 틀려서 잠시 막았습니다. 10분 뒤 다시 시도해 주세요.",
  expired: "이 요청은 끝났거나 내용이 바뀌었습니다. 화면을 새로 고쳐 주세요.",
  stale_text: "동의 안내 문구가 바뀌었습니다. 화면을 새로 고친 뒤 다시 읽고 동의해 주세요.",
  unavailable: "지금은 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  error: "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
};
const clientFail = (reason: ClientCaseFail["reason"]): ClientCaseFail => ({ ok: false, reason, message: CLIENT_CASE_MSG[reason] });

export interface CaseConsentRequest {
  id: string;
  requestedScope: CaseScope;
  expiresAt: string;
  preview: PublicCase;
}
export interface MyCaseConsent {
  id: string;
  caseTitle: string;
  status: CaseStatus;
  scope: CaseScope;
  consentedAt: string;
}

async function clientCall(kind: "requests" | "consent" | "withdraw", refCode: unknown, last4: unknown, ip: string, extra: string, args: Record<string, unknown>) {
  const key = signingKey();
  if (!key) return { fail: clientFail("unavailable") };
  const input = normalizeLookupInput(refCode, last4);
  if (!input) return { fail: clientFail("invalid") };
  const clientHash = clientHashOf(key, ip);
  const signedAt = Date.now();
  const nonce = randomUUID();
  const msg = `public_case_${kind}|${signedAt}|${nonce}|${clientHash}|${input.refCode}|${input.last4}${extra}`;
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;
  const { data, error } = await sb.rpc(`public_progress_case_${kind}`, {
    p_ref_code: input.refCode, p_phone_last4: input.last4, p_client_hash: clientHash, p_signed_at: signedAt, p_nonce: nonce, p_signature: signCaseCall(key, msg), ...args,
  });
  if (error) {
    const head = /^\s*([A-Z_]+):/.exec(error.message ?? "")?.[1] ?? "UNKNOWN";
    console.error(`[showcase.client.${kind}]`, error.code, head);
    return { fail: clientFail(head === "NOT_CONFIGURED" || head === "BAD_SIGNATURE" ? "unavailable" : "error") };
  }
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.ok !== true) {
    const e = String(d.error ?? "");
    const reason = ({ RATE_LIMITED: "rate_limited", INVALID: "invalid", EXPIRED: "expired", STALE_TEXT: "stale_text" } as const)[e as "RATE_LIMITED"] ?? "not_found";
    return { fail: clientFail(reason) };
  }
  return { data: d, sb };
}

/** 진행 조회 화면: 나에게 온 공개 동의 요청과 철회할 수 있는 내 동의 */
export async function caseRequestsFromRequest(refCode: unknown, last4: unknown): Promise<{ ok: true; textVersion: string; requests: CaseConsentRequest[]; consents: MyCaseConsent[] } | ClientCaseFail> {
  const r = await clientCall("requests", refCode, last4, clientIpFrom(await headers()), "", {});
  if (r.fail) return r.fail;
  return {
    ok: true,
    textVersion: String(r.data.consent_text_version ?? ""),
    ...toCaseLists(r.data),
  };
}

/** DB 동의 요청·내 동의 → 화면 형식. 접수번호 경로와 고객 계정 경로(FLOW-D)가 함께 쓴다 */
export function toCaseLists(d: Record<string, unknown>): { requests: CaseConsentRequest[]; consents: MyCaseConsent[] } {
  return {
    requests: arr(d.requests).flatMap((q) => {
      const preview = toPublicCase((q.preview ?? {}) as Record<string, unknown>);
      return preview ? [{ id: String(q.id), requestedScope: q.requested_scope as CaseScope, expiresAt: String(q.expires_at), preview }] : [];
    }),
    consents: arr(d.consents).map((k) => ({
      id: String(k.id), caseTitle: String(k.case_title ?? ""), status: String(k.status) as CaseStatus, scope: k.scope as CaseScope, consentedAt: String(k.consented_at),
    })),
  };
}

/** 고객 동의. 범위는 요청 범위 안에서만, 문구 판은 화면이 보여 준 판 */
export async function consentCaseFromRequest(refCode: unknown, last4: unknown, requestId: unknown, scope: unknown, textVersion: unknown): Promise<{ ok: true } | ClientCaseFail> {
  if (typeof requestId !== "string" || !UUID.test(requestId) || !isCaseScope(scope) || typeof textVersion !== "string" || textVersion.length > 60) return clientFail("invalid");
  const r = await clientCall("consent", refCode, last4, clientIpFrom(await headers()), `|${requestId}|${scopeSig(scope)}|${textVersion}`, {
    p_request_id: requestId, p_scope: scope, p_text_version: textVersion,
  });
  return r.fail ?? { ok: true };
}

/** 고객 철회. 공개 중이면 바로 내려가고 사진을 지운다 */
export async function withdrawCaseConsentFromRequest(refCode: unknown, last4: unknown, consentId: unknown): Promise<{ ok: true } | ClientCaseFail> {
  if (typeof consentId !== "string" || !UUID.test(consentId)) return clientFail("invalid");
  const r = await clientCall("withdraw", refCode, last4, clientIpFrom(await headers()), `|${consentId}`, { p_consent_id: consentId });
  if (r.fail) return r.fail;
  // 고객은 저장소 지우기 권한이 없다 → 내려간 사진은 관리자 목록이 열릴 때 adminCleanupCaseImages 가 지운다(1시간 뒤부터)
  return { ok: true };
}
