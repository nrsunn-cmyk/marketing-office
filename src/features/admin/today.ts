import "server-only";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** ADMIN-HOME-TODAY-01 관리자 첫 화면 「오늘 할 일」(migration 20261211003000). 관리자가 아니면 NOT_FOUND */
export interface AdminTodayItem {
  kind: "overdue" | "new" | "stale";
  /** overdue·new = 상담 id(/admin/inquiries?id=), stale = 작업 id(/admin/projects/<id>) */
  id: string;
  companyName: string;
  /** 상담은 서비스 이름(쉼표로 이음), 작업은 작업 제목 */
  title: string;
  /** new = 접수 시각 ISO, overdue = 다음 연락일 YYYY-MM-DD, stale = 단계 바뀐 때 ISO */
  at: string;
  /** stale 일 때 단계 코드 */
  stage?: string;
}
export interface AdminTodaySummary {
  /** total = 통합 목록 건수(새 상담이면서 연락할 상담은 한 번만). 세 숫자는 카드별 */
  counts: { newInquiries: number; overdueContacts: number; staleProjects: number; total: number };
  /** 최대 10, overdue → new → stale, 같은 상담은 overdue 한 번만 */
  items: AdminTodayItem[];
}

const KINDS = new Set(["overdue", "new", "stale"]);

export async function getAdminTodaySummary(): Promise<Result<AdminTodaySummary>> {
  type Rpc = { rpc: (fn: string) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }> };
  const sb = (await createSupabaseServerClient()) as unknown as Rpc;
  const { data, error } = await sb.rpc("admin_today_summary");
  if (error) {
    if (error.code === "42501" || /FORBIDDEN|permission denied/.test(error.message ?? "")) return fail("NOT_FOUND", "페이지를 찾을 수 없습니다.");
    console.error("[getAdminTodaySummary]", error.code ?? "UNKNOWN");
    return fail("ERROR", "오늘 할 일을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  const d = (data ?? {}) as { counts?: Record<string, unknown>; items?: unknown };
  const n = (v: unknown) => (typeof v === "number" ? v : 0);
  return ok({
    counts: { newInquiries: n(d.counts?.newInquiries), overdueContacts: n(d.counts?.overdueContacts), staleProjects: n(d.counts?.staleProjects), total: n(d.counts?.total) },
    items: (Array.isArray(d.items) ? (d.items as Record<string, unknown>[]) : [])
      .filter((x) => KINDS.has(String(x.kind)))
      .map((x) => ({
        kind: x.kind as AdminTodayItem["kind"],
        id: String(x.id),
        companyName: String(x.companyName ?? ""),
        title: String(x.title ?? ""),
        at: String(x.at ?? ""),
        ...(typeof x.stage === "string" ? { stage: x.stage } : {}),
      })),
  });
}
