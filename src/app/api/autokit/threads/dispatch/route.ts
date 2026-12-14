import { handleDispatch } from "@/features/autokit/shared/dispatch";
import { openThreadsAccount, type ThreadsAccountForUser } from "@/features/autokit/threads/lib/threads/memberAccount";
import { publishToThreads } from "@/features/autokit/threads/lib/posts/publish-core";

export const maxDuration = 300;

/** 쓰레드 예약 발행 실행 주소(본인 cron-job.org 가 1분마다 부름) */
function run(request: Request) {
  return handleDispatch<{ id: string; content: string; image_url: string | null }>(request, "threads", async (post, claim) => {
    const account = claim.account as (ThreadsAccountForUser & { user_id: string }) | null; // 공용 연동 1줄, 토큰은 줄 주인 id 로 푼다
    if (!account) throw new Error("연결된 Threads 계정이 없습니다.");
    return { ...(await publishToThreads(post, openThreadsAccount(account.user_id, account))) };
  });
}
export const GET = run;
export const POST = run;
