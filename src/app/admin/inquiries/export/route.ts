import { connection } from "next/server";
import { isAdmin } from "@/features/admin/server";
import { exportAdminPublicInquiriesCsv } from "@/features/admin/inquiry-search";
import { isPublicInquiryStatus } from "@/features/public-inquiries/contract";

/**
 * ADM-A5 공개 상담 CSV 내려받기(주인님 결정 2026-11-30). 관리자가 아니면 404(관리자 화면이 있다는 것도 알리지 않는다).
 * - 조건은 찾기와 같다(검색어·접수 기간·상태). 기간 필수·최대 5000건은 DB 가 막고, 내보낸 사실을 감사 기록에 남긴다.
 * - 개인정보 파일이라 캐시하지 않는다(no-store). 조건이 틀리면 400 + 한글 안내(화면 링크로 돌아가게).
 */
export async function GET(request: Request) {
  await connection();
  if (!(await isAdmin())) return new Response("페이지를 찾을 수 없습니다.", { status: 404 });
  const sp = new URL(request.url).searchParams;
  const pick = (k: string, max: number) => (sp.get(k) ?? "").slice(0, max);
  const status = sp.get("status");
  const r = await exportAdminPublicInquiriesCsv({
    q: pick("q", 60),
    from: pick("from", 10),
    to: pick("to", 10),
    status: isPublicInquiryStatus(status) ? status : null,
  });
  const noStore = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  if (!r.ok) {
    const code = r.code === "NOT_FOUND" ? 404 : r.code === "VALIDATION" ? 400 : 500;
    return new Response(`${r.message}\n\n공개 상담 화면(/admin/inquiries)으로 돌아가 조건을 고쳐 주세요.`, {
      status: code,
      headers: { ...noStore, "content-type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(r.data.csv, {
    status: 200,
    headers: {
      ...noStore,
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${r.data.filename}"`,
    },
  });
}
