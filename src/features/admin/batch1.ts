import "server-only";
import { createHmac } from "node:crypto";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * ADMIN-BATCH1-BACKEND-01(migration 20261129001000): 관리자 1차 묶음 서버 함수.
 *   ADM-A4 상담 접수 켜기·끄기 + 대체 연락처 / ADM-B1 가입 허용 명단 / ADM-C1 운영 상태판 / ADM-F1 전화번호 일괄 삭제
 * - 기존 관례 그대로: 관리자가 아니면 NOT_FOUND(화면은 notFound()). 관리자 판별·열람 기록은 DB 가 한다.
 * - 서버 기록(console)에는 오류 코드만. 이메일·전화번호·사유는 남기지 않는다.
 * - 화면(Front)은 이 함수들만 부른다. 문구·배치는 AGY 확정 뒤 바꿀 수 있다(여기 문구는 오류 안내만).
 */

type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
const rpcClient = async () => (await createSupabaseServerClient()) as unknown as Rpc;

const MSG = {
  notFound: "페이지를 찾을 수 없습니다.",
  error: "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  intakeConflict: "다른 관리자가 먼저 설정을 바꿨습니다. 새로 고친 뒤 다시 시도해 주세요.",
  listChanged: "그사이 상담 목록이 바뀌었습니다. 다시 찾은 뒤 삭제해 주세요.",
  allowNotFound: "허용 명단에 없는 이메일입니다.",
} as const;

const firstRow = (data: unknown) => (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
const textOrNull = (v: unknown) => (typeof v === "string" ? v : null);

/** DB 오류 → 결과. 「VALIDATION: 칸: 문구」는 문구만 화면에 보인다 */
function dbFail<T>(where: string, error: DbError, extra: Partial<Record<"CONFLICT" | "NOT_FOUND", string>> = {}): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", MSG.notFound);
  const v = /^\s*VALIDATION:\s*(?:[a-z_]+:\s*)?(.+)$/s.exec(m);
  if (v && /[가-힣]/.test(v[1]!)) {
    const t = v[1]!.trim();
    return fail("VALIDATION", t.endsWith(".") ? t : `${t}.`);
  }
  if (/^\s*CONFLICT:/.test(m) && extra.CONFLICT) return fail("CONFLICT", extra.CONFLICT);
  if (/^\s*NOT_FOUND:/.test(m) && extra.NOT_FOUND) return fail("NOT_FOUND", extra.NOT_FOUND);
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", MSG.error);
}

// ─────────────────────────────────────────────
// ADM-A4 상담 접수 켜기·끄기
// ─────────────────────────────────────────────
export const INTAKE_PAUSED_MESSAGE_MAX = 200;
export interface AdminInquiryIntake {
  enabled: boolean;
  pausedMessage: string | null;
  fallbackPhone: string | null;
  fallbackEmail: string | null;
  revision: number;
  updatedAt: string;
}

export async function getAdminInquiryIntake(): Promise<Result<AdminInquiryIntake>> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_get_inquiry_intake");
  if (error) return dbFail("getAdminInquiryIntake", error);
  const r = firstRow(data);
  if (!r || typeof r.intake_enabled !== "boolean") return fail("ERROR", MSG.error);
  return ok({
    enabled: r.intake_enabled,
    pausedMessage: textOrNull(r.paused_message),
    fallbackPhone: textOrNull(r.fallback_phone),
    fallbackEmail: textOrNull(r.fallback_email),
    revision: Number(r.revision),
    updatedAt: String(r.updated_at),
  });
}

/** 끌 때는 대표 전화나 이메일이 하나 이상 있어야 한다(DB 도 같은 규칙). expectedRevision = 화면이 본 판 */
export async function setAdminInquiryIntake(input: {
  enabled: boolean;
  pausedMessage?: string | null;
  fallbackPhone?: string | null;
  fallbackEmail?: string | null;
  expectedRevision: number;
}): Promise<Result<{ revision: number; updatedAt: string }>> {
  if (typeof input?.enabled !== "boolean") return fail("VALIDATION", "접수 켜기·끄기를 골라 주세요.");
  if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) return fail("CONFLICT", MSG.intakeConflict);
  const t = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const msg = t(input.pausedMessage);
  if ([...msg].length > INTAKE_PAUSED_MESSAGE_MAX) return fail("VALIDATION", `안내 문구는 ${INTAKE_PAUSED_MESSAGE_MAX}자 이하로 입력해 주세요.`);
  const phone = t(input.fallbackPhone);
  const email = t(input.fallbackEmail);
  if (!input.enabled && !phone && !email) return fail("VALIDATION", "접수를 끌 때는 대표 전화번호나 이메일을 하나 이상 입력해 주세요.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_set_inquiry_intake", {
    p_enabled: input.enabled,
    p_paused_message: msg || null,
    p_fallback_phone: phone || null,
    p_fallback_email: email || null,
    p_expected_revision: input.expectedRevision,
  });
  if (error) return dbFail("setAdminInquiryIntake", error, { CONFLICT: MSG.intakeConflict });
  const r = firstRow(data);
  if (!r) return fail("ERROR", MSG.error);
  return ok({ revision: Number(r.revision), updatedAt: String(r.updated_at) });
}

// ─────────────────────────────────────────────
// ADM-B1 가입 허용 명단
// ─────────────────────────────────────────────
export const ALLOWLIST_NOTE_MAX = 200;
const EMAIL_RE = /^[^@\s,;<>()]+@[^@\s,;<>()]+\.[^@\s,;<>()]+$/;
const normEmail = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

/** 추가. 이미 있으면 added=false(오류 아님). 이미 가입한 이메일이면 signedUp=true */
export async function addAdminSignupAllowlist(input: { email: string; note?: string | null }): Promise<Result<{ email: string; added: boolean; signedUp: boolean }>> {
  const email = normEmail(input?.email);
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return fail("VALIDATION", "이메일 주소 형식을 확인해 주세요.");
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if ([...note].length > ALLOWLIST_NOTE_MAX) return fail("VALIDATION", `메모는 ${ALLOWLIST_NOTE_MAX}자 이하로 입력해 주세요.`);
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_add_signup_allowlist", { p_email: email, p_note: note || null });
  if (error) return dbFail("addAdminSignupAllowlist", error);
  const r = firstRow(data);
  if (!r || typeof r.email !== "string") return fail("ERROR", MSG.error);
  return ok({ email: r.email, added: r.added === true, signedUp: r.signed_up === true });
}

/** 삭제. 이미 가입한 계정은 그대로 남는다(signedUp=true 면 화면이 알려 준다) */
export async function removeAdminSignupAllowlist(input: { email: string }): Promise<Result<{ email: string; signedUp: boolean }>> {
  const email = normEmail(input?.email);
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return fail("VALIDATION", "이메일 주소 형식을 확인해 주세요.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_remove_signup_allowlist", { p_email: email });
  if (error) return dbFail("removeAdminSignupAllowlist", error, { NOT_FOUND: MSG.allowNotFound });
  const r = firstRow(data);
  if (!r || typeof r.email !== "string") return fail("ERROR", MSG.error);
  return ok({ email: r.email, signedUp: r.signed_up === true });
}

// ─────────────────────────────────────────────
// ADM-C1 운영 상태판
// ─────────────────────────────────────────────
export interface AdminOpsStatus {
  checkedAt: string;
  migrations: { count: number; latest: string | null } | null;
  scheduleRunner:
    | { installed: false }
    | { installed: true; active: boolean; lastRunAt: string | null; lastStatus: string | null; failed24h: number };
  schedules: { waiting: number; overdue10min: number; due: number };
  inquirySigning: {
    dbKeyPresent: boolean;
    /** 서버 환경 변수 PUBLIC_INQUIRY_SIGNING_KEY 가 있는지 */
    appKeyPresent: boolean;
    /** DB 키와 서버 키가 같은지. 둘 중 하나라도 없으면 null */
    keysMatch: boolean | null;
  };
  inquiryIntake: { enabled: boolean; hasFallback: boolean; updatedAt: string | null };
  publicInquiries: { new: number; total: number; lastReceivedAt: string | null };
  accounts: { users: number; admins: number; allowlistPending: number };
}

/** DB 가 주는 지문과 같은 방식: HMAC(키, 고정 글자) 앞 12자. 키 값 자체는 어디에도 내보내지 않는다 */
export function signingFingerprint(key: string): string {
  return createHmac("sha256", key).update("ops_status_fingerprint", "utf8").digest("hex").slice(0, 12);
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v ?? 0) || 0);
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function toOpsStatus(raw: unknown, appKey: string): AdminOpsStatus {
  const s = obj(raw);
  const mig = s.migrations && typeof s.migrations === "object" ? obj(s.migrations) : null;
  const cr = obj(s.schedule_runner);
  const sc = obj(s.schedules);
  const sg = obj(s.inquiry_signing);
  const ik = obj(s.inquiry_intake);
  const pi = obj(s.public_inquiries);
  const ac = obj(s.accounts);
  const dbKeyPresent = sg.db_key_present === true;
  const fp = textOrNull(sg.fingerprint);
  return {
    checkedAt: String(s.checked_at ?? ""),
    migrations: mig ? { count: num(mig.count), latest: textOrNull(mig.latest) } : null,
    scheduleRunner:
      cr.installed === true
        ? { installed: true, active: cr.runner_active === true, lastRunAt: textOrNull(cr.last_run_at), lastStatus: textOrNull(cr.last_status), failed24h: num(cr.failed_24h) }
        : { installed: false },
    schedules: { waiting: num(sc.waiting), overdue10min: num(sc.overdue_10min), due: num(sc.due) },
    inquirySigning: {
      dbKeyPresent,
      appKeyPresent: appKey !== "",
      keysMatch: dbKeyPresent && fp && appKey ? signingFingerprint(appKey) === fp : null,
    },
    inquiryIntake: { enabled: ik.enabled !== false, hasFallback: ik.has_fallback === true, updatedAt: textOrNull(ik.updated_at) },
    publicInquiries: { new: num(pi.new), total: num(pi.total), lastReceivedAt: textOrNull(pi.last_received_at) },
    accounts: { users: num(ac.users), admins: num(ac.admins), allowlistPending: num(ac.allowlist_pending) },
  };
}

export async function getAdminOpsStatus(): Promise<Result<AdminOpsStatus>> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_ops_status");
  if (error) return dbFail("getAdminOpsStatus", error);
  if (!data || typeof data !== "object") return fail("ERROR", MSG.error);
  return ok(toOpsStatus(data, process.env.PUBLIC_INQUIRY_SIGNING_KEY?.trim() || ""));
}

// ─────────────────────────────────────────────
// ADM-F1 삭제 요청 처리(전화번호 기준)
//   1) findAdminInquiriesByPhone 으로 목록을 보여 준다 → 2) 주인님 확인 → 3) 그 id 목록 그대로 deleteAdminInquiriesByPhone.
//   그사이 목록이 바뀌면 CONFLICT(아무것도 지우지 않는다). 되돌릴 수 없다.
// ─────────────────────────────────────────────
export const BULK_DELETE_MAX = 500;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const phoneDigits = (v: unknown) => (typeof v === "string" ? v.replace(/[^0-9]/g, "") : "");
const PHONE_MSG = "전화번호를 숫자 8~15자리로 입력해 주세요.";

export interface AdminInquiryByPhone {
  id: string;
  refCode: string;
  createdAt: string;
  status: string;
  companyName: string;
}

export async function findAdminInquiriesByPhone(phone: string): Promise<Result<AdminInquiryByPhone[]>> {
  const d = phoneDigits(phone);
  if (typeof phone !== "string" || phone.length > 40 || d.length < 8 || d.length > 15) return fail("VALIDATION", PHONE_MSG);
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_find_public_inquiries_by_phone", { p_phone: d });
  if (error) return dbFail("findAdminInquiriesByPhone", error);
  const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  return ok(
    rows.map((r) => ({
      id: String(r.id),
      refCode: String(r.ref_code),
      createdAt: String(r.created_at),
      status: String(r.status),
      companyName: String(r.company_name ?? ""),
    })),
  );
}

export async function deleteAdminInquiriesByPhone(input: {
  phone: string;
  ids: string[];
  reason?: string | null;
}): Promise<Result<{ refCodes: string[] }>> {
  const d = phoneDigits(input?.phone);
  if (typeof input?.phone !== "string" || input.phone.length > 40 || d.length < 8 || d.length > 15) return fail("VALIDATION", PHONE_MSG);
  const ids = [...new Set(Array.isArray(input.ids) ? input.ids.filter((x) => typeof x === "string" && UUID_RE.test(x)) : [])];
  if (ids.length === 0 || ids.length !== new Set(input.ids).size) return fail("VALIDATION", "삭제할 상담을 먼저 찾아 주세요.");
  if (ids.length > BULK_DELETE_MAX) return fail("VALIDATION", `한 번에 ${BULK_DELETE_MAX}건까지만 삭제할 수 있습니다.`);
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if ([...reason].length > 200) return fail("VALIDATION", "삭제 사유는 200자 이하로 입력해 주세요.");
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_delete_public_inquiries_by_phone", { p_phone: d, p_expected_ids: ids, p_reason: reason || null });
  if (error) return dbFail("deleteAdminInquiriesByPhone", error, { CONFLICT: MSG.listChanged });
  const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  return ok({ refCodes: rows.map((r) => String(r.ref_code)) });
}

// ─────────────────────────────────────────────
// ADM-B3 관리자 명단 보기(migration 20261130005000). 읽기만 — 추가·삭제는 SQL Editor(권한 상승 길을 화면에 두지 않는다)
// ─────────────────────────────────────────────
export interface AdminMember {
  email: string | null;
  note: string | null;
  addedAt: string;
  lastSignInAt: string | null;
  isMe: boolean;
}

export async function listAdminMembers(): Promise<Result<AdminMember[]>> {
  const sb = await rpcClient();
  const { data, error } = await sb.rpc("admin_list_admins");
  if (error) return dbFail("listAdminMembers", error);
  return ok(
    ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      email: textOrNull(r.email),
      note: textOrNull(r.note),
      addedAt: String(r.added_at),
      lastSignInAt: textOrNull(r.last_sign_in_at),
      isMe: r.is_me === true,
    })),
  );
}
