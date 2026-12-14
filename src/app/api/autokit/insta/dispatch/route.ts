import { handleDispatch } from "@/features/autokit/shared/dispatch";
import { openInstaAccount, type InstaAccount } from "@/features/autokit/insta/lib/instagram/memberAccount";
import { publishToInstagram } from "@/features/autokit/insta/lib/posts/publish-core";

export const maxDuration = 300;

/** 인스타 예약 발행 실행 주소(본인 cron-job.org 가 1분마다 부름) */
function run(request: Request) {
  return handleDispatch<{ id: string; caption: string; hashtags: string[]; image_urls: string[] }>(request, "insta", async (post, claim) => {
    const account = claim.account as (InstaAccount & { user_id: string }) | null; // 공용 연동 1줄, 토큰은 줄 주인 id 로 푼다
    if (!account) throw new Error("연결된 인스타그램 계정이 없습니다.");
    return { ...(await publishToInstagram(post, openInstaAccount(account.user_id, account))) };
  });
}
export const GET = run;
export const POST = run;
