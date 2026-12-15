"use client";

// 「게시글 관리」 안 카드뉴스 예약·게시 기록(원본 v1.37 CardnewsPostsSection).
// AUTOKIT-CARDNEWS-02: 원본 cns_insta_posts·/api/cardnews/instagram/posts 대신 앱 인스타 글(post_type card_news)을 서버 액션으로 읽고 예약을 취소한다.
// 앱에는 「취소」 상태가 없어 취소한 예약은 임시저장으로 돌아간다(위 게시글 목록에서 다시 예약·게시).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CANCEL_CONFIRM, formatKst } from "@/features/autokit/insta/cardnews/lib/schedule";
import { cancelCardnewsScheduleAction, listCardnewsPostsAction, type CardnewsPostRow, type CardnewsPostStatus } from "@/features/autokit/insta/cardnews/lib/instaPostActions";

export const STATUS: Record<CardnewsPostStatus, { text: string; cls: string }> = {
  draft: { text: "임시저장", cls: "bg-slate-500/15 text-slate-400" },
  scheduled: { text: "예약됨", cls: "bg-sky-500/15 text-sky-300" },
  publishing: { text: "게시 중", cls: "bg-amber-500/15 text-amber-300" },
  published: { text: "게시됨", cls: "bg-emerald-500/15 text-emerald-300" },
  failed: { text: "실패", cls: "bg-red-500/15 text-red-300" },
};

/** 게시 기록 한 줄의 시각 문구 — 예약은 예약 시각, 게시는 게시 시각 기준(원본 postTimeLabel) */
export function postTimeLabel(p: CardnewsPostRow): string {
  if (p.status === "scheduled") return `${formatKst(p.scheduled_at)} ${p.error_message ? "다시 시도 예정" : "예약"}`;
  if (p.published_at) return `${formatKst(p.published_at)} 게시`;
  return `${formatKst(p.created_at)} 등록`;
}

export function CardnewsPostsSection() {
  const [posts, setPosts] = useState<CardnewsPostRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canceling, setCanceling] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await listCardnewsPostsAction();
      if (d.posts) setPosts(d.posts);
      else setError(d.error ?? "카드뉴스 게시 기록을 불러오지 못했습니다.");
    } catch {
      setError("카드뉴스 게시 기록을 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 취소 중에는 다른 취소 버튼을 막고, 성공하면 다시 불러오기 전에 바로 바꾼다(원본 useScheduledPostCancel)
  async function cancel(id: string) {
    if (canceling) return;
    // 실수로 누르는 것을 막는다(AUTOKIT-CARDNEWS-CANCEL-CONFIRM-01)
    if (!window.confirm(CANCEL_CONFIRM)) return;
    setError(null);
    setCanceling(id);
    try {
      const r = await cancelCardnewsScheduleAction(id);
      if (r.error) setError(r.error);
      else setPosts((cur) => (cur ? cur.map((p) => (p.id === id ? { ...p, status: "draft", scheduled_at: null } : p)) : cur));
    } catch {
      setError("예약을 취소하지 못했습니다.");
    } finally {
      setCanceling(null);
      void load();
    }
  }

  const pending = posts?.filter((p) => p.status === "scheduled").length ?? 0;

  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-100">
          🎨 카드뉴스 예약·게시 기록 {pending > 0 && <span className="text-sm font-medium text-sky-400">(예약 {pending}건 대기)</span>}
        </h2>
        <Link href="/admin/autokit/insta/cardnews" className="text-xs font-medium text-pink-400 hover:underline">
          카드뉴스 스튜디오 열기 →
        </Link>
      </div>
      {error && <p className="mb-2 text-xs text-red-400">{error}</p>}
      <div className="rounded-lg border border-neutral-200 bg-white">
        {posts === null ? (
          <p className="p-4 text-sm text-neutral-500">불러오는 중...</p>
        ) : posts.length === 0 ? (
          <p className="p-4 text-sm text-neutral-500">카드뉴스 스튜디오에서 게시하거나 예약한 기록이 없습니다(최근 30건까지 표시).</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {posts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 p-4 text-xs text-neutral-500">
                <span className={`rounded-full px-2 py-0.5 font-bold ${STATUS[p.status].cls}`}>{STATUS[p.status].text}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-neutral-900">{p.caption || "카드뉴스"}</span>
                <span>{postTimeLabel(p)}</span>
                <span>· {p.page_count}장</span>
                {p.permalink && (
                  <a href={p.permalink} target="_blank" rel="noreferrer" className="font-bold text-pink-400 underline">
                    게시물 보기
                  </a>
                )}
                {p.status === "scheduled" && (
                  <button
                    type="button"
                    disabled={!!canceling}
                    onClick={() => void cancel(p.id)}
                    className="min-h-[32px] rounded-md border border-neutral-200 px-2.5 py-1 font-medium text-neutral-600 hover:bg-neutral-100 disabled:opacity-50"
                  >
                    {canceling === p.id ? "취소하는 중..." : "예약 취소"}
                  </button>
                )}
                {(p.status === "failed" || p.status === "scheduled") && p.error_message && (
                  <span className={`w-full ${p.status === "failed" ? "text-red-400" : "text-amber-400"}`}>{p.error_message}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
