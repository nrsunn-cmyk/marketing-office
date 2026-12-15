"use client";

// 원본 InstaWeekPosts(카드뉴스 홈 「📊 최근 7일 게시」) — AUTOKIT-CARDNEWS-02: 게시 기록은 앱 인스타 글(card_news)에서, 그래프는 앱 WeekReplyPanel.
import { useEffect, useState } from "react";
import { WeekReplyPanel, type PanelClasses } from "@/features/autokit/insta/components/weekChart/WeekReplyPanel";
import type { DayCount } from "@/features/autokit/insta/lib/weekChart/bucket";
import { loadCardnewsWeekAction, loadCardnewsWeekDayAction } from "@/features/autokit/insta/cardnews/lib/instaPostActions";

const LABELS = {
  title: "날짜별 게시",
  noun: "게시",
  list: "게시한 글 목록",
  empty: "이날 게시한 글이 없어요.",
  more: "최근 {n}건까지 보여요.",
  replyIcon: "📝",
};

export function CardnewsWeekPosts({ classes, cardClassName, defaultOpen = false }: { classes: PanelClasses; cardClassName: string; defaultOpen?: boolean }) {
  const [days, setDays] = useState<DayCount[] | null>(null);
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    // 기록을 못 불러와도 다른 기능은 쓸 수 있다
    loadCardnewsWeekAction().then(setDays, () => setDays([]));
  }, []);

  if (!days) return null;
  const total = days.reduce((s, d) => s + d.count, 0);

  return (
    <div className={cardClassName}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={`flex w-full items-center justify-between gap-2 text-left text-sm font-bold ${open ? "mb-4" : ""}`}>
        <span>
          📊 최근 7일 게시 <span className={`font-normal ${classes.muted}`}>{total}건</span>
        </span>
        <span className={`text-xs font-normal ${classes.muted}`}>{open ? "접기 ▲" : "그래프 보기 ▼"}</span>
      </button>
      {open && <WeekReplyPanel days={days} loadDay={loadCardnewsWeekDayAction} classes={classes} labels={LABELS} />}
    </div>
  );
}
