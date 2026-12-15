"use client";

import { useState } from "react";
import type { SchedulerState } from "@/features/autokit/shared/scheduler";
import { setScheduledPublishingPaused } from "@/features/autokit/insta/lib/actions/scheduler";

// 게시글 목록 위 「예약 발행 상태」 줄. 예약은 글마다 하고, 여기서는 전체 일시정지·재개만 한다.
const STATE_TEXT: Record<SchedulerState["state"], { label: string; tone: string; help: string }> = {
  running: { label: "내 cron-job.org 실행 중", tone: "text-emerald-700", help: "예약 시각이 되면 내 cron-job.org가 자동으로 발행합니다." },
  idle: { label: "내 cron-job.org 대기", tone: "text-neutral-700", help: "남은 예약이 없어 쉬는 중입니다. 글을 예약하면 자동으로 켜집니다." },
  paused: { label: "일시정지됨", tone: "text-amber-700", help: "예약한 글이 있어도 발행하지 않습니다. 재개하면 다시 발행합니다(24시간 넘게 지난 예약은 올리지 않음)." },
  "no-key": { label: "cron-job.org 키 미등록", tone: "text-rose-700", help: "예약 발행에는 관리자 공용 cron-job.org API 키가 필요합니다." },
};

// onChanged: 화면이 상태를 직접 불러오는 곳(카드뉴스)에서 일시정지·재개 뒤 다시 불러오게 한다
export function SchedulePublishingControl({ initial, onChanged }: { initial: SchedulerState; onChanged?: () => void }) {
  const state = initial.state;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const info = STATE_TEXT[state];

  async function toggle(pause: boolean) {
    setBusy(true);
    setMessage("");
    const result = await setScheduledPublishingPaused(pause);
    setBusy(false);
    setMessage(result.error ?? result.notice ?? "");
    if (!result.error) onChanged?.();
  }

  return <div className="mb-4 flex flex-col gap-2 rounded-xl border border-neutral-200 bg-white p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
    <div>
      <p className="font-semibold text-neutral-900">⏰ 예약 발행: <span className={info.tone}>{info.label}</span> <span className="font-normal text-neutral-500">· 예약 대기 {initial.scheduled}건</span></p>
      <p className="mt-0.5 text-xs text-neutral-500">{info.help}{state === "no-key" && <> <a className="font-semibold underline" href="/admin/autokit/insta/settings">설정 → ⏰ 예약 발행</a></>}</p>
      {message && <p className="mt-1 text-xs text-neutral-700" role="status">{message}</p>}
    </div>
    {(state === "running" || state === "idle") && <button type="button" disabled={busy} onClick={() => void toggle(true)} className="shrink-0 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 disabled:opacity-40">{busy ? "처리 중…" : "⏸ 예약 발행 일시정지"}</button>}
    {state === "paused" && <button type="button" disabled={busy} onClick={() => void toggle(false)} className="shrink-0 rounded-lg bg-neutral-800 px-3 py-1.5 text-xs font-semibold text-[#ffffff] hover:bg-neutral-700 disabled:cursor-not-allowed disabled:bg-neutral-300 disabled:text-neutral-700">{busy ? "처리 중…" : "▶ 예약 발행 재개"}</button>}
  </div>;
}
