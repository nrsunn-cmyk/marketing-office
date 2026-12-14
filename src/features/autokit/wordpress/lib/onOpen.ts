import "server-only";
// 앱: 원본은 매일 03:50 Vercel Cron(/api/cron/cleanup)이 서비스 키로 모든 회원의 ① 예약 확인 ② 30일 정리를 했다.
// 앱은 서비스 키를 쓰지 않으므로(C05) 관리자가 대시보드·보관함을 열 때 본인 것만 같은 일을 한다(RLS 가 본인 행만 준다).
// 실패해도 화면은 그대로 연다(원본도 확인 실패는 다음 번에 다시 본다).
import { syncScheduled } from "./syncScheduled";
import { runCleanup } from "./cleanup";

 
type AdminDb = any;

export async function runChecksOnOpen(admin: AdminDb): Promise<void> {
  try { await syncScheduled(admin, { budgetMs: 8_000 }); } catch { /* 다음에 열 때 다시 */ }
  try { await runCleanup(admin); } catch { /* 다음에 열 때 다시 */ }
}
