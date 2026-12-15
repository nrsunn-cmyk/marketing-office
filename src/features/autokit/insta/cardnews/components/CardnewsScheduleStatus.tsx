"use client";

// 원본 카드뉴스 SchedulePublishingControl(예약 상태 줄) 자리 — AUTOKIT-CARDNEWS-02: 앱 인스타 게시글 관리의 같은 상태 줄을 그대로 쓴다.
// 카드뉴스 화면은 브라우저에서 그리므로 상태를 직접 불러오고, refreshKey 가 바뀌면(예약·취소 뒤) 다시 불러온다.
import { useCallback, useEffect, useState } from "react";
import type { SchedulerState } from "@/features/autokit/shared/scheduler";
import { SchedulePublishingControl } from "@/features/autokit/insta/components/posts/SchedulePublishingControl";
import { loadCardnewsSchedulerStateAction } from "@/features/autokit/insta/cardnews/lib/instaPostActions";

export function CardnewsScheduleStatus({ refreshKey = 0 }: { refreshKey?: number }) {
  const [info, setInfo] = useState<SchedulerState | null>(null);
  const load = useCallback(() => {
    loadCardnewsSchedulerStateAction().then(setInfo, () => undefined);
  }, []);
  useEffect(load, [load, refreshKey]);
  if (!info) return null;
  return <SchedulePublishingControl initial={info} onChanged={load} />;
}
