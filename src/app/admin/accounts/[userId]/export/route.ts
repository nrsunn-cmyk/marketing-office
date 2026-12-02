import { connection } from "next/server";
import { exportAccountQuotesPdf, exportAccountRecordsCsv } from "@/features/admin/purge";
import { isAdmin } from "@/features/admin/server";

/**
 * ADM-B2-PURGE-01 영구 삭제 전 법정 보관용 내보내기(주인님 결정 2026-12-01 ③). ?format=csv | pdf
 * 관리자가 아니면 404. 거래 기록 파일이라 캐시하지 않는다(no-store). 내보낸 사실은 DB 가 감사 기록에 남긴다.
 */
export async function GET(request: Request, ctx: RouteContext<"/admin/accounts/[userId]/export">) {
  await connection();
  if (!(await isAdmin())) return new Response("페이지를 찾을 수 없습니다.", { status: 404 });
  const { userId } = await ctx.params;
  const format = new URL(request.url).searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const noStore = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  const r = format === "pdf" ? await exportAccountQuotesPdf(userId) : await exportAccountRecordsCsv(userId);
  if (!r.ok) {
    const code = r.code === "NOT_FOUND" ? 404 : r.code === "VALIDATION" ? 400 : 500;
    return new Response(`${r.message}\n\n계정 화면(/admin/accounts/${encodeURIComponent(userId)})으로 돌아가 주세요.`, {
      status: code,
      headers: { ...noStore, "content-type": "text/plain; charset=utf-8" },
    });
  }
  const body = "pdf" in r.data ? new Uint8Array(r.data.pdf) : r.data.csv;
  return new Response(body, {
    status: 200,
    headers: {
      ...noStore,
      "content-type": "pdf" in r.data ? "application/pdf" : "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${r.data.filename}"`,
    },
  });
}
