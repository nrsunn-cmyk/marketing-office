import "server-only";
import type { TaxMode } from "@/domain/quote";
import type { QuoteDocument } from "@/features/quotes/document";
import { renderQuotesPdf } from "@/features/quotes/pdf";
import type { SupplierRow } from "@/features/quotes/server";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { csvCell } from "./inquiry-search";
import { purgeProgressFileTrash } from "./request-projects";

/**
 * ADM-B2-PURGE-01(migration 20261201009000): 정지 계정 데이터 영구 삭제 · 숨긴 자료 영구 삭제.
 * 주인님 결정(2026-12-01): 정지 30일 뒤만 / 계정은 익명화(감사 기록 보존) / 삭제 전 견적·거래 기록 내보내기(CSV·PDF) / AGY 1안 화면.
 * - 관리자가 아니면 NOT_FOUND. 서버 기록에는 오류 코드만 남긴다(이메일·사유를 찍지 않는다).
 * - 로그인 계정 익명화(이메일 바꾸기·영구 정지)는 Auth 관리 API 라 앱에서 하지 않는다(규칙 C05). 운영 스크립트 scripts/ops/anonymize-account.mjs.
 */
type DbError = { code?: string; message: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError | null }> };
type Storage = { storage: { from: (b: string) => { remove: (paths: string[]) => Promise<{ data: unknown; error: { message: string } | null }> } } };
const client = async () => (await createSupabaseServerClient()) as unknown as Rpc & Storage;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PURGE_REASON_MAX = 200;
export const HIDDEN_PURGE_CONFIRM = "영구 삭제";
export const PURGE_RETENTION_DAYS = 30;

function dbFail<T>(where: string, error: DbError): Result<T> {
  const m = error.message ?? "";
  if (error.code === "42501" || /FORBIDDEN|permission denied/.test(m)) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
  const v = /^\s*VALIDATION:\s*(?:[a-z_]+:\s*)?(.+)$/s.exec(m);
  if (v && /[가-힣]/.test(v[1]!)) return fail("VALIDATION", v[1]!.trim().replace(/([^.])$/, "$1."));
  const c = /^\s*CONFLICT:\s*(.+)$/s.exec(m);
  if (c && /[가-힣]/.test(c[1]!)) return fail("CONFLICT", c[1]!.trim().replace(/([^.])$/, "$1."));
  if (/^\s*NOT_FOUND:/.test(m)) return fail("NOT_FOUND", "찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
  console.error(`[${where}]`, error.code ?? "UNKNOWN");
  return fail("ERROR", "관리자 작업을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
}
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const str = (v: unknown) => (typeof v === "string" ? v : null);

// ─────────────────────────────────────────────
// 계정 데이터 영구 삭제
// ─────────────────────────────────────────────
export interface AccountPurgePreview {
  userId: string;
  email: string;
  workspaceId: string | null;
  isAdmin: boolean;
  isSelf: boolean;
  suspended: boolean;
  suspendedAt: string | null;
  daysSuspended: number | null;
  eligibleOn: string | null;
  retentionMet: boolean;
  purgedAt: string | null;
  /** 영향 3칸: 연쇄 삭제 업무실·프로젝트 / 함께 파기되는 저장소 파일 / 보존되는 감사 기록 */
  rowsTotal: number;
  projects: number;
  clients: number;
  tables: Array<{ table: string; rows: number }>;
  files: { count: number; bytes: number };
  auditKept: number;
  /** 법정 보관 대상(0건이면 내보내기 없이도 진행) */
  records: { quotes: number; quoteVersions: number; deliveryRecords: number };
  fingerprint: string;
}

export function toPurgePreview(d: Record<string, unknown>): AccountPurgePreview {
  const files = (d.files ?? {}) as Record<string, unknown>;
  const rec = (d.records ?? {}) as Record<string, unknown>;
  const tables = Object.entries((d.tables ?? {}) as Record<string, unknown>)
    .map(([table, rows]) => ({ table, rows: num(rows) }))
    .sort((a, b) => b.rows - a.rows || a.table.localeCompare(b.table));
  return {
    userId: String(d.user_id),
    email: String(d.email ?? ""),
    workspaceId: str(d.workspace_id),
    isAdmin: d.is_admin === true,
    isSelf: d.is_self === true,
    suspended: d.suspended === true,
    suspendedAt: str(d.suspended_at),
    daysSuspended: d.days_suspended === null || d.days_suspended === undefined ? null : num(d.days_suspended),
    eligibleOn: str(d.eligible_on),
    retentionMet: d.retention_met === true,
    purgedAt: str(d.purged_at),
    rowsTotal: num(d.rows_total),
    projects: num(d.projects),
    clients: num(d.clients),
    tables,
    files: { count: num(files.count), bytes: num(files.bytes) },
    auditKept: num(d.audit_kept),
    records: { quotes: num(rec.quotes), quoteVersions: num(rec.quote_versions), deliveryRecords: num(rec.delivery_records) },
    fingerprint: String(d.fingerprint ?? ""),
  };
}

/** 법정 보관 대상이 있는지(견적·견적 판·납품 기록) */
export const hasLegalRecords = (p: Pick<AccountPurgePreview, "records">) => p.records.quotes + p.records.quoteVersions + p.records.deliveryRecords > 0;

/** 화면 단추를 켤 수 있는지(서버도 같은 것을 다시 검사한다) */
export function purgeBlocker(p: AccountPurgePreview): string | null {
  if (p.purgedAt) return "이미 영구 삭제한 계정입니다.";
  if (p.isSelf) return "자기 계정은 삭제할 수 없습니다.";
  if (p.isAdmin) return "관리자 계정은 삭제할 수 없습니다. 먼저 관리자 명단에서 빼 주세요.";
  if (!p.suspended) return "이용 정지한 계정만 영구 삭제할 수 있습니다.";
  if (!p.retentionMet)
    return `이용 정지 후 ${PURGE_RETENTION_DAYS}일이 지나야 영구 삭제할 수 있습니다. (현재 ${p.daysSuspended ?? 0}일 경과 · 삭제 가능일: ${p.eligibleOn ?? "-"})`;
  return null;
}

export async function previewAccountPurge(userId: string): Promise<Result<AccountPurgePreview>> {
  if (!UUID.test(userId)) return fail("NOT_FOUND", "계정을 찾을 수 없습니다.");
  const sb = await client();
  const { data, error } = await sb.rpc("admin_preview_account_purge", { p_user: userId });
  if (error) return dbFail("previewAccountPurge", error);
  return ok(toPurgePreview((data ?? {}) as Record<string, unknown>));
}

export interface PurgeInput {
  userId: string;
  confirmEmail: string;
  reason: string;
  fingerprint: string;
  /** 「견적·거래 기록을 내보내 별도 보관했습니다」 체크 */
  exported: boolean;
  /** 「복구할 수 없음을 이해했습니다」 체크 */
  irreversible: boolean;
}

export function purgeInputError(i: PurgeInput): string | null {
  if (!UUID.test(i.userId)) return "계정을 찾을 수 없습니다.";
  if (!i.confirmEmail.trim()) return "확인을 위해 대상 계정의 이메일을 그대로 입력해 주세요.";
  const r = i.reason.trim();
  if (!r || [...r].length > PURGE_REASON_MAX) return `삭제 사유를 ${PURGE_REASON_MAX}자 이내로 적어 주세요.`;
  if (!/^[0-9a-f]{32}$/.test(i.fingerprint)) return "미리 보기를 다시 열어 확인한 뒤 실행해 주세요.";
  if (!i.irreversible) return "복구할 수 없다는 안내에 동의해 주세요.";
  return null;
}

export async function purgeAccountWorkspace(i: PurgeInput): Promise<Result<{ rows: number; filesQueued: number; filesRemoved: number }>> {
  const e = purgeInputError(i);
  if (e) return fail("VALIDATION", e);
  const sb = await client();
  // 법정 보관 대상이 0건이면 내보낼 것이 없으므로 체크 없이 진행한다(서버가 미리 보기로 다시 확인)
  let exported = i.exported;
  if (!exported) {
    const p = await sb.rpc("admin_preview_account_purge", { p_user: i.userId });
    if (p.error) return dbFail("purgeAccountWorkspace.preview", p.error);
    exported = !hasLegalRecords(toPurgePreview((p.data ?? {}) as Record<string, unknown>));
  }
  const { data, error } = await sb.rpc("admin_purge_account_workspace", {
    p_user: i.userId,
    p_confirm_email: i.confirmEmail.trim(),
    p_reason: i.reason.trim(),
    p_fingerprint: i.fingerprint,
    p_exported: exported,
  });
  if (error) return dbFail("purgeAccountWorkspace", error);
  const d = (data ?? {}) as Record<string, unknown>;
  const rows = Object.values((d.deleted ?? {}) as Record<string, unknown>).reduce<number>((s, v) => s + num(v), 0);
  // 저장소 파일 정리(실패해도 목록에 남아 다음 정리 때 지운다)
  const removed = await purgeAccountStorageTrash().catch(() => ok(0));
  return ok({ rows, filesQueued: num(d.files_queued), filesRemoved: removed.ok ? removed.data : 0 });
}

/** 지울 파일 목록 정리: 버킷별로 저장소에서 지운 뒤 DB 에 확인(저장소에 남은 것은 확인되지 않는다). 확인된 개수 */
export async function purgeAccountStorageTrash(): Promise<Result<number>> {
  const sb = await client();
  const l = await sb.rpc("admin_list_purge_storage_trash", { p_limit: 500 });
  if (l.error) return dbFail("purgeAccountStorageTrash", l.error);
  const items = (Array.isArray(l.data) ? l.data : []) as Array<{ bucket: string; key: string }>;
  if (items.length === 0) return ok(0);
  const byBucket = new Map<string, string[]>();
  for (const it of items) byBucket.set(it.bucket, [...(byBucket.get(it.bucket) ?? []), it.key]);
  for (const [bucket, keys] of byBucket) {
    for (let i = 0; i < keys.length; i += 100) {
      const r = await sb.storage.from(bucket).remove(keys.slice(i, i + 100));
      if (r.error) console.error("[purgeAccountStorageTrash.remove]", "REMOVE_FAILED");
    }
  }
  const c = await sb.rpc("admin_confirm_purge_storage_trash", { p_items: items });
  if (c.error) return dbFail("purgeAccountStorageTrash", c.error);
  return ok(num(c.data));
}

// ─────────────────────────────────────────────
// 법정 보관용 내보내기(CSV · PDF)
// ─────────────────────────────────────────────
type Row = Record<string, unknown>;
interface ExportBundle {
  workspace_id: string | null;
  workspace_name?: string;
  quotes: Row[];
  quote_versions: Row[];
  quote_items: Row[];
  delivery_records: Row[];
  clients: Row[];
  projects: Row[];
  quote_documents: Array<{ version: Row; quote_number: string | null; project_title: string | null; items: Row[] }>;
}

async function exportBundle(userId: string): Promise<Result<ExportBundle>> {
  if (!UUID.test(userId)) return fail("NOT_FOUND", "계정을 찾을 수 없습니다.");
  const sb = await client();
  const { data, error } = await sb.rpc("admin_export_account_records", { p_user: userId });
  if (error) return dbFail("exportAccountRecords", error);
  return ok(data as ExportBundle);
}

const CSV_HEAD = ["구분", "견적 번호", "견적 판 ID", "발행일", "고객", "프로젝트", "항목 순번", "항목 이름", "수량", "단가(원)", "금액(원)", "공급가(원)", "세액(원)", "합계(원)", "기록 ID", "기록 시각", "내용(JSON)"];

/** 견적 판·항목·납품 기록을 한 CSV 로(엑셀에서 한글이 깨지지 않게 BOM) */
export function buildRecordsCsv(b: ExportBundle): string {
  const lines = [CSV_HEAD.map(csvCell).join(",")];
  const push = (cells: unknown[]) => lines.push(cells.map(csvCell).join(","));
  for (const q of b.quote_documents) {
    const v = q.version;
    const customer = ((v.customer_snapshot ?? {}) as Row).name;
    push(["견적", q.quote_number, v.id, v.issue_date, customer, q.project_title, "", "", "", "", "", v.subtotal_won, v.tax_won, v.total_won, "", v.created_at, ""]);
    for (const it of q.items) {
      push(["견적 항목", q.quote_number, v.id, "", "", "", it.position, it.name, num(it.quantity_hundredths) / 100, it.unit_price_won, it.line_amount_won, "", "", "", it.id, "", ""]);
    }
  }
  for (const d of b.delivery_records) {
    push(["납품 기록", "", "", "", "", "", "", "", "", "", "", "", "", "", d.id, d.created_at, JSON.stringify(d)]);
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

export function toQuoteDocument(q: ExportBundle["quote_documents"][number]): QuoteDocument {
  const v = q.version;
  const sup = (v.supplier_snapshot ?? {}) as unknown as SupplierRow;
  return {
    status: "final",
    quoteNumber: q.quote_number,
    issueDate: str(v.issue_date),
    validUntil: str(v.valid_until),
    projectTitle: q.project_title ?? "",
    supplier: {
      legalName: sup.legal_name ?? "",
      representative: sup.representative ?? null,
      businessNumber: sup.business_number ?? null,
      phone: sup.phone ?? null,
      email: sup.email ?? null,
      address: sup.address ?? null,
      businessType: sup.extra?.business_type ?? null,
      businessItem: sup.extra?.business_item ?? null,
      contactPerson: sup.extra?.contact_person ?? null,
      bankAccount: sup.extra?.bank_account ?? null,
    },
    customer: { name: String(((v.customer_snapshot ?? {}) as Row).name ?? "") },
    items: q.items.map((it) => ({
      position: num(it.position),
      name: String(it.name ?? ""),
      description: str(it.description),
      quantityHundredths: num(it.quantity_hundredths),
      unitPriceWon: num(it.unit_price_won),
      lineAmountWon: num(it.line_amount_won),
    })),
    taxMode: v.tax_mode as TaxMode,
    taxRateBasisPoints: num(v.tax_rate_bp),
    subtotalWon: num(v.subtotal_won),
    taxWon: num(v.tax_won),
    totalWon: num(v.total_won),
    paymentTerms: str(v.payment_terms),
    notes: str(v.notes),
  };
}

const fileStamp = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export async function exportAccountRecordsCsv(userId: string): Promise<Result<{ csv: string; filename: string; count: number }>> {
  const b = await exportBundle(userId);
  if (!b.ok) return b;
  return ok({ csv: buildRecordsCsv(b.data), filename: `nadaum-records-${userId.slice(0, 8)}-${fileStamp()}.csv`, count: b.data.quote_documents.length + b.data.delivery_records.length });
}

export async function exportAccountQuotesPdf(userId: string): Promise<Result<{ pdf: Buffer; filename: string; count: number }>> {
  const b = await exportBundle(userId);
  if (!b.ok) return b;
  if (b.data.quote_documents.length === 0) return fail("NOT_FOUND", "내보낼 견적이 없습니다.");
  const pdf = await renderQuotesPdf(b.data.quote_documents.map(toQuoteDocument), "보관용 견적서 묶음");
  return ok({ pdf, filename: `nadaum-quotes-${userId.slice(0, 8)}-${fileStamp()}.pdf`, count: b.data.quote_documents.length });
}

// ─────────────────────────────────────────────
// 숨긴 자료 영구 삭제(신청 프로젝트 자료함)
// ─────────────────────────────────────────────
export interface HiddenItemPurgePreview {
  id: string;
  title: string;
  hidden: boolean;
  hiddenAt: string | null;
  fileName: string | null;
  fileBytes: number;
  hasFile: boolean;
  attachedUpdates: number;
  auditKept: number;
}

export async function previewHiddenItemPurge(itemId: string): Promise<Result<HiddenItemPurgePreview>> {
  if (!UUID.test(itemId)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  const sb = await client();
  const { data, error } = await sb.rpc("admin_preview_hidden_item_purge", { p_item_id: itemId });
  if (error) return dbFail("previewHiddenItemPurge", error);
  const d = (data ?? {}) as Record<string, unknown>;
  return ok({
    id: String(d.id),
    title: String(d.title ?? ""),
    hidden: d.hidden === true,
    hiddenAt: str(d.hidden_at),
    fileName: str(d.file_name),
    fileBytes: num(d.file_bytes),
    hasFile: d.has_file === true,
    attachedUpdates: num(d.attached_updates),
    auditKept: num(d.audit_kept),
  });
}

export async function purgeHiddenItem(input: { itemId: string; confirm: string; reason: string }): Promise<Result<{ fileQueued: boolean }>> {
  if (!UUID.test(input.itemId)) return fail("NOT_FOUND", "찾을 수 없습니다.");
  if (input.confirm.trim() !== HIDDEN_PURGE_CONFIRM) return fail("VALIDATION", `확인을 위해 「${HIDDEN_PURGE_CONFIRM}」라고 입력해 주세요.`);
  const r = input.reason.trim();
  if (!r || [...r].length > PURGE_REASON_MAX) return fail("VALIDATION", `삭제 사유를 ${PURGE_REASON_MAX}자 이내로 적어 주세요.`);
  const sb = await client();
  const { data, error } = await sb.rpc("admin_purge_hidden_item", { p_item_id: input.itemId, p_confirm: input.confirm.trim(), p_reason: r });
  if (error) return dbFail("purgeHiddenItem", error);
  // 파일은 트리거가 지울 파일 목록에 넣었다. 바로 정리해 둔다(실패해도 다음 정리 때 지운다)
  await purgeProgressFileTrash().catch(() => undefined);
  return ok({ fileQueued: (data as Record<string, unknown> | null)?.file_queued === true });
}
