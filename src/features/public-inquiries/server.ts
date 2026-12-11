import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { after, connection } from "next/server";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseAnonClient, createSupabaseServerClient } from "@/server/supabase/server";
import {
  PUBLIC_INQUIRY_CONSENT_VERSION,
  PUBLIC_INQUIRY_SERVICES,
  isPublicInquiryField,
  normalizePublicInquiryInput,
  validatePublicInquiry,
  type PublicInquiryFieldErrors,
  type PublicInquirySubmitResult,
} from "./contract";

/**
 * NADAUM-BRAND-BACKEND-01 (3B): 공개 상담 접수 서버 함수.
 * - 서명 키 PUBLIC_INQUIRY_SIGNING_KEY = DB app.server_secrets 'public_inquiry_signing'(migration 20261123010000 이 만든 값).
 *   키가 없으면 접수를 끈다(unavailable). 서명 없는 직접 RPC 호출은 DB 가 BAD_SIGNATURE 로 거절한다.
 * - 접속자 구분값 client_hash = HMAC(키, "client|" + IP). IP 원문은 DB 로 보내지 않는다.
 * - 개인정보(이름·전화·내용)는 서버 기록(console)에 남기지 않는다. 오류 코드만 남긴다.
 * - 화면(Front)은 서버 동작에서 submitPublicInquiryFromRequest(입력, { honeypot, startedAt }) 를 부른다.
 */

const signingKey = () => process.env.PUBLIC_INQUIRY_SIGNING_KEY?.trim() || "";

/** 사람이 폼을 채우는 데 걸리는 최소 시간(ms). 이보다 빠르면 자동 제출로 본다 */
export const MIN_FILL_MS = 2500;

/** 접수를 기다리는 한도 */
const SUBMIT_WAIT_MS = 8000;
const MSG = {
  unavailable: "지금은 온라인 상담 접수를 받을 수 없습니다. 잠시 후 다시 시도해 주세요.",
  // 끊긴 요청은 저장됐을 수도 있다. 「저장하지 못했다」고 하면 두 번 접수하게 된다
  timeout: "접수됐는지 확인하지 못했습니다. 다시 보내면 두 번 접수될 수 있으니, 잠시 기다렸다가 다시 시도하거나 나다움에 확인해 주세요. 입력하신 내용은 그대로 있습니다.",
  error: "상담 신청을 저장하지 못했습니다. 입력하신 내용은 그대로 있으니 잠시 후 다시 시도해 주세요.",
  tooFast: "잠시 후 다시 시도해 주세요.",
  fillFast: "너무 빨리 보내셨습니다. 몇 초 뒤 다시 보내 주세요.",
  validation: "입력 내용을 확인해 주세요.",
  // ADMIN-BATCH1(20261129001000): 관리자가 접수를 끈 경우. 대체 연락처는 화면이 getPublicInquiryIntake() 로 읽어 함께 보여 준다
  closed: "지금은 온라인 상담 접수를 잠시 쉬고 있습니다. 안내된 연락처로 문의해 주세요.",
} as const;

export function signPublicInquiry(key: string, signedAt: number, nonce: string, clientHash: string, payload: string): string {
  return createHmac("sha256", key).update(`public_inquiry_submit|${signedAt}|${nonce}|${clientHash}|${payload}`, "utf8").digest("hex");
}

export function clientHashOf(key: string, ip: string): string {
  return createHmac("sha256", key).update(`client|${ip}`, "utf8").digest("hex");
}

/** 요청 머리글에서 접속 IP. Vercel 은 x-forwarded-for 첫 값이 실제 접속자다. 없으면 "unknown"(모두 한 묶음으로 제한된다) */
export function clientIpFrom(h: Pick<Headers, "get">): string {
  const xff = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (xff || h.get("x-real-ip")?.trim() || "unknown").slice(0, 100);
}

type RpcCaller = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null; status?: number }>;
};

// QA-ADMIN-PURPOSE-01 P6: DB 의 「잠시 후」 거절에 기다릴 기준을 붙인다(창 크기는 submit_public_inquiry 의 10분·1시간 interval)
const RATE_WAIT: Record<string, string> = {
  "잠시 후 다시 시도해 주세요": "짧은 시간에 여러 번 보내셨습니다. 약 10분 뒤 다시 시도해 주세요.",
  "지금 접수가 많습니다. 잠시 후 다시 시도해 주세요": "지금 접수가 많습니다. 약 1시간 뒤 다시 시도해 주세요.",
};

/** DB 오류 → 화면 결과. "VALIDATION: 칸: 문구" 는 그 칸에 단다 */
export function submitErrorFromDb(error: { code?: string; message: string }): PublicInquirySubmitResult {
  const m = /^\s*([A-Z_]+):\s*(.*)$/s.exec(error.message ?? "");
  const head = m?.[1] ?? "";
  const detail = (m?.[2] ?? "").trim();
  if (head === "VALIDATION") {
    const f = /^([a-z_]+):\s*(.+)$/s.exec(detail);
    const fieldErrors: PublicInquiryFieldErrors = {};
    if (f && isPublicInquiryField(f[1]!)) fieldErrors[f[1] as keyof PublicInquiryFieldErrors] = /[.다요]$/.test(f[2]!) ? f[2]! : `${f[2]}.`;
    return { ok: false, reason: "validation", message: MSG.validation, fieldErrors };
  }
  if (head === "RATE_LIMITED") {
    const wait = RATE_WAIT[detail];
    if (wait) return { ok: false, reason: "rate_limited", message: wait };
    return { ok: false, reason: "rate_limited", message: /[가-힣]/.test(detail) ? (/[.다요]$/.test(detail) ? detail : `${detail}.`) : MSG.tooFast };
  }
  if (head === "INTAKE_CLOSED") return { ok: false, reason: "unavailable", message: MSG.closed };
  console.error("[submitPublicInquiry]", error.code, head || "UNKNOWN");
  if (head === "NOT_CONFIGURED" || head === "BAD_SIGNATURE") return { ok: false, reason: "unavailable", message: MSG.unavailable };
  return { ok: false, reason: "error", message: MSG.error };
}

/**
 * 접수. 순서: 키 확인 → 사람 확인(허니팟·작성 시간) → 입력 검사 → 서명 → DB.
 * 허니팟·너무 빠른 제출은 저장하지 않고 rate_limited 로 돌려준다(가짜 성공은 주지 않는다).
 */
export async function submitPublicInquiry(
  raw: unknown,
  meta: { ip: string; honeypot?: string | null; startedAt?: number | null; now?: number },
): Promise<PublicInquirySubmitResult> {
  const key = signingKey();
  if (!key) return { ok: false, reason: "unavailable", message: MSG.unavailable };
  const now = meta.now ?? Date.now();
  if ((meta.honeypot ?? "").trim() !== "") return { ok: false, reason: "rate_limited", message: MSG.tooFast };
  if (typeof meta.startedAt === "number" && Number.isFinite(meta.startedAt) && now - meta.startedAt < MIN_FILL_MS) {
    return { ok: false, reason: "rate_limited", message: MSG.fillFast };
  }

  const input = normalizePublicInquiryInput(raw);
  const fieldErrors = validatePublicInquiry(input);
  if (Object.keys(fieldErrors).length > 0) return { ok: false, reason: "validation", message: MSG.validation, fieldErrors };

  const payload = JSON.stringify({
    company_name: input.company_name,
    contact_name: input.contact_name,
    phone: input.phone,
    services: input.services.filter((s) => (PUBLIC_INQUIRY_SERVICES as readonly string[]).includes(s)),
    other_service: input.other_service,
    message: input.message,
    reference_url: input.reference_url,
    desired_timeline: input.desired_timeline,
    budget_range: input.budget_range,
    privacy_consent: true,
    consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const clientHash = clientHashOf(key, meta.ip);
  const nonce = randomUUID();
  const signedAt = now;
  // 로그인 쿠키를 쓰면 토큰 갱신을 되풀이하느라 한도를 넘길 수 있어 익명으로 부른다(접수는 로그인과 무관, 서명으로 확인)
  const sb = (await createSupabaseAnonClient({ timeoutMs: SUBMIT_WAIT_MS })) as unknown as RpcCaller;
  const { data, error, status } = await sb.rpc("submit_public_inquiry", {
    p_payload: payload,
    p_client_hash: clientHash,
    p_signed_at: signedAt,
    p_nonce: nonce,
    p_signature: signPublicInquiry(key, signedAt, nonce, clientHash, payload),
  });
  if (error && dbErrorKind(error, status) === "TIMEOUT") {
    console.error("[submitPublicInquiry]", "TIMEOUT");
    return { ok: false, reason: "error", message: MSG.timeout };
  }
  if (error) return submitErrorFromDb(error);
  const row = (Array.isArray(data) ? data[0] : data) as { ref_code?: unknown; created_at?: unknown } | undefined;
  if (!row || typeof row.ref_code !== "string") {
    console.error("[submitPublicInquiry]", "EMPTY_RESULT");
    return { ok: false, reason: "error", message: MSG.error };
  }
  // ADM-A3: 응답을 보낸 뒤 새 상담 알림을 보낸다(대기열은 DB 트리거가 이미 만들었다). 알림 실패가 접수 결과를 바꾸지 않는다
  try {
    after(async () => {
      const { dispatchNotifications } = await import("@/features/notifications/dispatch");
      await dispatchNotifications().catch(() => undefined);
    });
  } catch {
    // 요청 밖(시험 등)에서는 after 를 쓸 수 없다. 알림은 다음 「지금 보내기」·주기 호출 때 나간다
  }
  return { ok: true, refCode: row.ref_code, receivedAt: String(row.created_at ?? "") };
}

/** 서버 동작용: 요청 머리글에서 IP 를 읽어 submitPublicInquiry 를 부른다 */
export async function submitPublicInquiryFromRequest(
  raw: unknown,
  opts: { honeypot?: string | null; startedAt?: number | null } = {},
): Promise<PublicInquirySubmitResult> {
  const h = await headers();
  return submitPublicInquiry(raw, { ip: clientIpFrom(h), honeypot: opts.honeypot, startedAt: opts.startedAt });
}

// ─────────────────────────────────────────────
// NADAUM-INQUIRY-DELETE-BACKEND-01: 관리자 건별 영구 삭제(migration 20261123011000)
//   관리자만(아니면 NOT_FOUND — 관리자 화면이 있다는 것도 알리지 않는 기존 관례). 되돌릴 수 없다.
//   DB 가 admin_access_log 에 참조 번호·사유만 남긴다(개인정보 없음). 서버 기록에도 사유·개인정보를 남기지 않는다.
// ─────────────────────────────────────────────
export const PUBLIC_INQUIRY_DELETE_REASON_MAX = 200;
const DELETE_MSG = {
  notFound: "상담 접수를 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.",
  reason: `삭제 사유는 ${PUBLIC_INQUIRY_DELETE_REASON_MAX}자 이하로 입력해 주세요.`,
  error: "상담을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.",
} as const;

type DeleteRpc = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
};

/** 관리자 화면에서 상담 1건을 영구 삭제한다. 성공하면 삭제된 id 와 참조 번호(refCode) */
export async function deletePublicInquiryAsAdmin(input: {
  id: string;
  reason?: string | null;
}): Promise<Result<{ id: string; refCode: string }>> {
  const id = typeof input?.id === "string" ? input.id.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return fail("NOT_FOUND", DELETE_MSG.notFound);
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if ([...reason].length > PUBLIC_INQUIRY_DELETE_REASON_MAX) return fail("VALIDATION", DELETE_MSG.reason);

  const sb = (await createSupabaseServerClient()) as unknown as DeleteRpc;
  const { data, error } = await sb.rpc("admin_delete_public_inquiry", { p_inquiry_id: id, p_reason: reason || null });
  if (error) {
    const m = error.message ?? "";
    if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
    if (/^\s*NOT_FOUND:/.test(m)) return fail("NOT_FOUND", DELETE_MSG.notFound);
    if (/^\s*VALIDATION:/.test(m)) return fail("VALIDATION", DELETE_MSG.reason);
    console.error("[deletePublicInquiryAsAdmin]", error.code ?? "UNKNOWN");
    return fail("ERROR", DELETE_MSG.error);
  }
  const row = (Array.isArray(data) ? data[0] : data) as { id?: unknown; ref_code?: unknown } | undefined;
  if (!row || typeof row.ref_code !== "string") {
    console.error("[deletePublicInquiryAsAdmin]", "EMPTY_RESULT");
    return fail("ERROR", DELETE_MSG.error);
  }
  return ok({ id: String(row.id ?? id), refCode: row.ref_code });
}

// ─────────────────────────────────────────────
// ADMIN-BATCH1-BACKEND-01(20261129001000) ADM-A4: 공개 폼이 읽는 접수 상태와 대체 연락처(익명 가능)
//   읽기에 실패하면 켜짐으로 본다(폼을 보여 주되, 실제로 꺼져 있으면 DB 트리거가 INTAKE_CLOSED 로 막는다).
// ─────────────────────────────────────────────
/** 접수 상태를 기다리는 최대 시간. 넘으면 끊고 기본값(켜짐)을 쓴다(공개 사례 PUBLIC_WAIT_MS 와 같은 값) */
const INTAKE_WAIT_MS = 4000;
type IntakeRpc = { rpc: (fn: string) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null; status?: number }> };

export interface PublicInquiryIntake {
  enabled: boolean;
  pausedMessage: string | null;
  fallbackPhone: string | null;
  fallbackEmail: string | null;
}
export const PUBLIC_INQUIRY_INTAKE_OPEN: PublicInquiryIntake = { enabled: true, pausedMessage: null, fallbackPhone: null, fallbackEmail: null };

/**
 * 서버 기록에 남길 오류 분류. 오류 원문(message)은 주소·입력값이 섞일 수 있어 남기지 않는다.
 * DB·PostgREST 코드 | TIMEOUT(끊김) | NETWORK(연결 실패) | HTTP_<상태> | UNKNOWN
 */
export function dbErrorKind(error: { code?: string; message?: string }, status?: number): string {
  if (/^([0-9A-Z]{5}|PGRST[0-9A-Z]{1,5})$/.test(error.code ?? "")) return error.code!;
  if (status === 0) return /^(AbortError|TimeoutError):/.test(error.message ?? "") ? "TIMEOUT" : "NETWORK";
  return status && status >= 400 && status <= 599 ? `HTTP_${status}` : "UNKNOWN";
}

export async function getPublicInquiryIntake(): Promise<PublicInquiryIntake> {
  // 미리 그리기(prerender)에서 빼낸다. 안 그러면 버려진 요청이 실패로 기록되고(거짓 경보), 로그인한 사람은 Date.now 경고까지 난다(POST-85-ERROR-TRIAGE)
  await connection();
  // 누구에게나 같은 공개 값이라 쿠키 없이 읽는다. 쿠키로 읽으면 로그인 토큰 갱신 재시도(최대 30초)가 시간 제한 밖에서 더해진다
  const sb = (await createSupabaseAnonClient({ timeoutMs: INTAKE_WAIT_MS })) as unknown as IntakeRpc;
  const { data, error, status } = await sb.rpc("public_inquiry_intake_status");
  if (error) {
    console.error("[getPublicInquiryIntake]", dbErrorKind(error, status));
    return PUBLIC_INQUIRY_INTAKE_OPEN;
  }
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!r || typeof r.intake_enabled !== "boolean") return PUBLIC_INQUIRY_INTAKE_OPEN;
  const t = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  return { enabled: r.intake_enabled, pausedMessage: t(r.paused_message), fallbackPhone: t(r.fallback_phone), fallbackEmail: t(r.fallback_email) };
}
