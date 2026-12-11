"use server";

import { revalidatePath } from "next/cache";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { pauseScheduler, resumeScheduler } from "@/features/autokit/shared/scheduler";

export async function setScheduledPublishingPaused(paused: boolean): Promise<{ error?: string; notice?: string }> {
  const user = await requireProgramAccess();
  try {
    let notice = "예약 발행을 재개했습니다.";
    if (paused) {
      const { jobStopped } = await pauseScheduler("threads", user.id);
      notice = jobStopped ? "예약 발행을 일시정지했습니다." : "일시정지했습니다. cron-job.org 작업 끄기는 실패해 다음 호출 때 다시 시도합니다(그동안에도 실행하지 않습니다).";
    } else await resumeScheduler("threads", user.id);
    revalidatePath("/admin/autokit/threads/posts");
    return { notice };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "처리하지 못했습니다." };
  }
}
