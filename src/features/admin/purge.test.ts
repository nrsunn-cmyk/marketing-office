import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** ADM-B2-PURGE-01 서버 함수: 입력 검사·RPC 인자·결과 변환·오류 숨김·저장소 정리·CSV(가짜 클라이언트). DB 규칙은 tests/db/account-purge.test.ts */
const st = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args?: Record<string, unknown> }>,
  result: {} as Record<string, { data: unknown; error: unknown }>,
  removed: [] as Array<[string, string[]]>,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/features/quotes/pdf", () => ({ renderQuotesPdf: async (docs: unknown[]) => Buffer.from(`PDF:${docs.length}`) }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      st.calls.push({ fn, args });
      return st.result[fn] ?? { data: null, error: null };
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          st.removed.push([bucket, paths]);
          return { data: null, error: null };
        },
      }),
    },
  }),
}));
const m = await import("./purge");

const U = "11111111-1111-4111-8111-111111111111";
const W = "22222222-2222-4222-8222-222222222222";
const FP = "0123456789abcdef0123456789abcdef";
const raw = (o: Record<string, unknown> = {}) => ({
  user_id: U, email: "t@example.test", workspace_id: W, is_admin: false, is_self: false, suspended: true, suspended_at: "2026-10-01T00:00:00Z",
  days_suspended: 61, eligible_on: "2026-10-31", retention_met: true, purged_at: null, rows_total: 12, projects: 2, clients: 2,
  tables: { "public.projects": 2, "public.artifact_versions": 5 }, files: { count: 3, bytes: 4096 }, audit_kept: 7,
  records: { quotes: 1, quote_versions: 2, delivery_records: 0 }, fingerprint: FP, ...o,
});
const input = (o: Partial<Parameters<typeof m.purgeAccountWorkspace>[0]> = {}) => ({ userId: U, confirmEmail: "t@example.test", reason: "탈퇴 요청", fingerprint: FP, exported: true, irreversible: true, ...o });
let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  st.calls.length = 0;
  st.removed.length = 0;
  st.result = {};
  errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => errSpy.mockRestore());

describe("미리 보기 변환·단추 막는 이유", () => {
  it("표는 행 수 많은 순, 영향 3칸·법정 보관 수", () => {
    const p = m.toPurgePreview(raw());
    expect(p.tables).toEqual([{ table: "public.artifact_versions", rows: 5 }, { table: "public.projects", rows: 2 }]);
    expect([p.rowsTotal, p.files, p.auditKept, p.records]).toEqual([12, { count: 3, bytes: 4096 }, 7, { quotes: 1, quoteVersions: 2, deliveryRecords: 0 }]);
    expect(m.hasLegalRecords(p)).toBe(true);
    expect(m.hasLegalRecords(m.toPurgePreview(raw({ records: { quotes: 0, quote_versions: 0, delivery_records: 0 } })))).toBe(false);
  });
  it("막는 이유: 이미 삭제 > 자기 > 관리자 > 정지 안 함 > 30일(AGY 확정 문구)", () => {
    const b = (o: Record<string, unknown>) => m.purgeBlocker(m.toPurgePreview(raw(o)));
    expect(b({})).toBeNull();
    expect(b({ purged_at: "x", is_self: true })).toBe("이미 영구 삭제한 계정입니다.");
    expect(b({ is_self: true, is_admin: true })).toBe("자기 계정은 삭제할 수 없습니다.");
    expect(b({ is_admin: true })).toMatch(/관리자 계정은/);
    expect(b({ suspended: false })).toBe("이용 정지한 계정만 영구 삭제할 수 있습니다.");
    expect(b({ retention_met: false, days_suspended: 12, eligible_on: "2026-12-19" })).toBe("이용 정지 후 30일이 지나야 영구 삭제할 수 있습니다. (현재 12일 경과 · 삭제 가능일: 2026-12-19)");
  });
  it("잘못된 id 는 RPC 를 부르지 않고 NOT_FOUND, 권한 오류는 NOT_FOUND 로 숨김", async () => {
    expect(await m.previewAccountPurge("x")).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(st.calls).toEqual([]);
    st.result.admin_preview_account_purge = { data: null, error: { code: "42501", message: "FORBIDDEN" } };
    expect(await m.previewAccountPurge(U)).toMatchObject({ ok: false, code: "NOT_FOUND", message: "페이지를 찾을 수 없습니다." });
  });
});

describe("실행", () => {
  it("입력 검사: 이메일·사유·지문·복구 불가 동의", async () => {
    expect(m.purgeInputError(input())).toBeNull();
    expect(m.purgeInputError(input({ confirmEmail: " " }))).toMatch(/이메일을 그대로/);
    expect(m.purgeInputError(input({ reason: "가".repeat(201) }))).toMatch(/200자/);
    expect(m.purgeInputError(input({ fingerprint: "zz" }))).toMatch(/미리 보기를 다시/);
    expect(m.purgeInputError(input({ irreversible: false }))).toMatch(/복구할 수 없다는/);
    expect(await m.purgeAccountWorkspace(input({ irreversible: false }))).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls).toEqual([]);
  });
  it("RPC 인자·삭제 행 합계·저장소 정리(버킷별 지운 뒤 확인)", async () => {
    st.result.admin_purge_account_workspace = { data: { deleted: { "public.projects": 2, "public.tasks": 3 }, files_queued: 2 }, error: null };
    st.result.admin_list_purge_storage_trash = { data: [{ bucket: "source-assets", key: `${W}/a/original.pdf` }, { bucket: "video-files", key: `${W}/video-files/b.mp4` }], error: null };
    st.result.admin_confirm_purge_storage_trash = { data: 2, error: null };
    expect(await m.purgeAccountWorkspace(input({ confirmEmail: " t@example.test ", reason: " 탈퇴 요청 " }))).toEqual({ ok: true, data: { rows: 5, filesQueued: 2, filesRemoved: 2 } });
    expect(st.calls[0]).toEqual({ fn: "admin_purge_account_workspace", args: { p_user: U, p_confirm_email: "t@example.test", p_reason: "탈퇴 요청", p_fingerprint: FP, p_exported: true } });
    expect(st.removed).toEqual([["source-assets", [`${W}/a/original.pdf`]], ["video-files", [`${W}/video-files/b.mp4`]]]);
    expect(st.calls.map((c) => c.fn)).toEqual(["admin_purge_account_workspace", "admin_list_purge_storage_trash", "admin_confirm_purge_storage_trash"]);
  });
  it("내보내기 체크가 없으면: 법정 보관 0건일 때만 true 로 보낸다", async () => {
    st.result.admin_preview_account_purge = { data: raw({ records: { quotes: 0, quote_versions: 0, delivery_records: 0 } }), error: null };
    await m.purgeAccountWorkspace(input({ exported: false }));
    expect(st.calls[1]!.args!.p_exported).toBe(true);
    st.calls.length = 0;
    st.result.admin_preview_account_purge = { data: raw(), error: null };
    await m.purgeAccountWorkspace(input({ exported: false }));
    expect(st.calls[1]!.args!.p_exported).toBe(false);
  });
  it("DB 거절 문구는 한글 그대로, 지문 다름은 CONFLICT, 그 밖은 일반 문구(코드만 기록)", async () => {
    st.result.admin_purge_account_workspace = { data: null, error: { code: "22023", message: "VALIDATION: confirm: 확인 문구가 대상 이메일과 같지 않습니다" } };
    expect(await m.purgeAccountWorkspace(input())).toMatchObject({ ok: false, code: "VALIDATION", message: "확인 문구가 대상 이메일과 같지 않습니다." });
    st.result.admin_purge_account_workspace = { data: null, error: { code: "P0001", message: "CONFLICT: 미리 보기 뒤 데이터가 바뀌었습니다. 미리 보기를 다시 열어 확인한 뒤 실행해 주세요" } };
    expect(await m.purgeAccountWorkspace(input())).toMatchObject({ ok: false, code: "CONFLICT", message: expect.stringMatching(/미리 보기를 다시 열어/) });
    st.result.admin_purge_account_workspace = { data: null, error: { code: "XX000", message: "internal t@example.test" } };
    expect(await m.purgeAccountWorkspace(input())).toMatchObject({ ok: false, code: "ERROR" });
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("t@example.test");
  });
});

describe("내보내기", () => {
  const bundle = {
    workspace_id: W, quotes: [], quote_versions: [], quote_items: [], clients: [], projects: [],
    delivery_records: [{ id: "d1", created_at: "2026-11-01T00:00:00Z", note: "=SUM(A1)" }],
    quote_documents: [{
      quote_number: "Q-2026-0001", project_title: "로고",
      version: { id: "v1", issue_date: "2026-11-01", valid_until: null, customer_snapshot: { name: "=위험 고객" }, supplier_snapshot: { legal_name: "공급사", extra: { bank_account: "1-2" } }, tax_mode: "EXCLUSIVE", tax_rate_bp: 1000, subtotal_won: 1000, tax_won: 100, total_won: 1100, payment_terms: null, notes: null, created_at: "t" },
      items: [{ id: "i1", position: 1, name: "시안", description: null, quantity_hundredths: 150, unit_price_won: 400, line_amount_won: 600 }],
    }],
  };
  it("CSV: BOM·머리줄·견적/항목/납품 줄, 수식 주입 막음, 수량은 100으로 나눔", async () => {
    st.result.admin_export_account_records = { data: bundle, error: null };
    const r = await m.exportAccountRecordsCsv(U);
    if (!r.ok) throw new Error("실패");
    const lines = r.data.csv.split("\r\n");
    expect(r.data.csv.startsWith("﻿\"구분\"")).toBe(true);
    expect(lines[1]).toContain(`"견적","Q-2026-0001","v1","2026-11-01","'=위험 고객","로고"`);
    expect(lines[2]).toContain(`"견적 항목","Q-2026-0001","v1","","","","1","시안","1.5","400","600"`);
    expect(lines[3]).toMatch(/^"납품 기록"/);
    expect(r.data).toMatchObject({ count: 2, filename: expect.stringMatching(/^nadaum-records-11111111-\d{4}-\d{2}-\d{2}\.csv$/) });
  });
  it("PDF: 견적 문서로 바꿔 한 묶음, 견적 0건이면 NOT_FOUND", async () => {
    st.result.admin_export_account_records = { data: bundle, error: null };
    const r = await m.exportAccountQuotesPdf(U);
    expect(r.ok && r.data.pdf.toString()).toBe("PDF:1");
    const d = m.toQuoteDocument(bundle.quote_documents[0]!);
    expect(d).toMatchObject({ quoteNumber: "Q-2026-0001", customer: { name: "=위험 고객" }, supplier: { legalName: "공급사", bankAccount: "1-2" }, totalWon: 1100 });
    expect(d.items[0]).toEqual({ position: 1, name: "시안", description: null, quantityHundredths: 150, unitPriceWon: 400, lineAmountWon: 600 });
    st.result.admin_export_account_records = { data: { ...bundle, quote_documents: [] }, error: null };
    expect(await m.exportAccountQuotesPdf(U)).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});

describe("숨긴 자료 영구 삭제", () => {
  it("확인 문구·사유 검사 뒤 RPC, 그다음 자료 파일 정리", async () => {
    expect(await m.purgeHiddenItem({ itemId: U, confirm: "삭제", reason: "정리" })).toMatchObject({ ok: false, message: "확인을 위해 「영구 삭제」라고 입력해 주세요." });
    expect(await m.purgeHiddenItem({ itemId: U, confirm: "영구 삭제", reason: "" })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(st.calls).toEqual([]);
    st.result.admin_purge_hidden_item = { data: { deleted: true, file_queued: true }, error: null };
    st.result.admin_list_progress_file_trash = { data: ["p/i/x.png"], error: null };
    expect(await m.purgeHiddenItem({ itemId: U, confirm: " 영구 삭제 ", reason: " 정리 " })).toEqual({ ok: true, data: { fileQueued: true } });
    expect(st.calls[0]).toEqual({ fn: "admin_purge_hidden_item", args: { p_item_id: U, p_confirm: "영구 삭제", p_reason: "정리" } });
    expect(st.removed).toEqual([["client-progress", ["p/i/x.png"]]]);
  });
});
