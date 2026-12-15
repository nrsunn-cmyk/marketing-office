"use client";

// 📤 인스타그램 게시(원본 v1.18 즉시 · v1.19 예약).
// AUTOKIT-CARDNEWS-02: 원본은 카드를 JPEG로 그려 cardnews-images 에 올리고 cns_insta_posts 로 게시·예약했다.
// 앱은 카드를 JPEG로 그려 피드 글과 같은 이미지 자리(autokit-post-images/{본인}/insta/)에 올린 뒤,
// 앱 인스타 글(autokit_insta_posts, post_type card_news)로 저장해 기존 즉시 게시·예약 발행(cron-job.org)을 그대로 탄다.
// 원본의 「이 카드뉴스의 게시 기록」·「이미 게시했습니다」 안내는 앱 인스타 글에 카드뉴스 프로젝트 연결 칸이 없어 빼고, 기록은 게시글 관리에서 본다.
import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, Camera, ExternalLink, Loader2, Send } from "lucide-react";
import { useStudio } from "./ProjectProvider";
import { BTN_PRIMARY, Card, ErrorNote, INPUT } from "./ui";
import { renderCardToJpegBlob } from "@/features/autokit/insta/cardnews/lib/renderClient";
import { formatKst, kstLocalToIso } from "@/features/autokit/insta/cardnews/lib/schedule";
import { uploadImageDirect } from "@/features/autokit/insta/lib/uploadImageClient";
import { createCardnewsPostAction, getCardnewsInstaStatusAction, type InstaStatus } from "@/features/autokit/insta/cardnews/lib/instaPostActions";
import { CardnewsScheduleStatus } from "../CardnewsScheduleStatus";

/** 지금부터 1시간 뒤(한국 시간)를 datetime-local 기본값으로 */
function defaultLocal(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000 + 9 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 16);
}

export function InstagramPublishPanel() {
  const { project } = useStudio();
  const { pages, style, plan, caption } = project;
  const [status, setStatus] = useState<InstaStatus | null>(null);
  const [text, setText] = useState(caption?.fullCaption ?? "");
  const [mode, setMode] = useState<"now" | "schedule">("now");
  const [when, setWhen] = useState(defaultLocal);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [permalink, setPermalink] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let alive = true;
    getCardnewsInstaStatusAction()
      .then((d) => alive && setStatus(d))
      .catch(() => alive && setStatus({ connected: false, username: "", expired: false, connectUrl: "/admin/autokit/insta/settings" }));
    return () => {
      alive = false;
    };
  }, []);

  // 캡션을 새로 만들면 게시 문구 칸도 따라 바꾼다(직접 고친 뒤에는 그대로 둠)
  useEffect(() => {
    if (caption?.fullCaption && !text) setText(caption.fullCaption);
  }, [caption?.fullCaption]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = status?.connected && !status.expired;
  const count = pages.length;

  /** 카드를 JPEG로 그려 인스타 글 이미지 자리에 올리고 공개 주소를 돌려준다 */
  async function uploadCards(): Promise<string[]> {
    setBusy(`카드 ${count}장을 JPEG로 만드는 중…`);
    const blobs: Blob[] = [];
    for (const p of pages) blobs.push(await renderCardToJpegBlob(p, style, plan.ratio, p.imageUrl));
    setBusy("이미지를 올리는 중…");
    const urls: string[] = [];
    for (let i = 0; i < blobs.length; i++) {
      const up = await uploadImageDirect(new File([blobs[i]], `card-${i + 1}.jpg`, { type: "image/jpeg" }));
      if (!up.url) throw new Error(up.error || "이미지를 올리지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.");
      urls.push(up.url);
    }
    return urls;
  }

  async function submit() {
    setError(null);
    setDone(null);
    setPermalink(null);
    const scheduledAt = mode === "schedule" ? kstLocalToIso(when) : null;
    if (mode === "schedule" && !scheduledAt) return setError("예약 날짜와 시간을 정해 주세요.");
    try {
      const imageUrls = await uploadCards();
      setBusy(mode === "now" ? "인스타그램에 게시하는 중…(장수가 많으면 1~2분 걸릴 수 있어요)" : "예약을 저장하는 중…");
      const data = await createCardnewsPostAction({ imageUrls, caption: text, scheduledAt });
      if ("error" in data) throw new Error(data.error);
      setDone(mode === "now" ? `@${data.username} 계정에 게시했습니다.` : `${formatKst(data.scheduledAt)}에 @${data.username} 계정으로 게시되도록 예약했습니다(예약 시각 후 1분 안에 내 cron-job.org가 올립니다).`);
      setPermalink(data.permalink);
      setAgree(false);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "처리하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-100"><Camera className="h-4 w-4 text-pink-400" /> 인스타그램에 올리기</h2>
        {status && (
          ready ? (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">연결됨 · @{status.username}</span>
          ) : (
            <a href={status.connectUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
              {status.expired ? "연결 만료 — 다시 연결" : "연결 필요"} <ExternalLink className="h-3 w-3" />
            </a>
          )
        )}
      </div>
      <p className="text-[11px] text-slate-400">
        「API키등록·플랫폼연동」에서 내 인스타그램 계정을 <b className="text-slate-200">한 번만 연결</b>하면 피드 글과 카드뉴스 모두 바로 씁니다. 비즈니스·크리에이터 계정만 게시할 수 있고, {count === 1 ? "1장은 피드 1장으로" : `${count}장은 캐러셀(카드뉴스)로`} 올라갑니다.
      </p>

      <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#262c3d] bg-[#0d0f17] p-1" role="group" aria-label="게시 방식">
        {([["now", "지금 게시", Send], ["schedule", "예약 게시", CalendarClock]] as const).map(([v, label, Icon]) => (
          <button key={v} type="button" aria-pressed={mode === v} onClick={() => setMode(v)} className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold ${mode === v ? "bg-purple-600 text-white" : "text-slate-400 hover:bg-[#1e2230]"}`}>
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>
      {mode === "schedule" && (
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-slate-300">예약 날짜·시간 (한국 시간 · 10분 뒤~60일 안)</span>
          <input type="datetime-local" className={`${INPUT} max-w-64`} value={when} onChange={(e) => setWhen(e.target.value)} aria-label="예약 날짜와 시간" />
        </label>
      )}
      {mode === "schedule" && <CardnewsScheduleStatus refreshKey={refreshKey} />}

      <label className="block">
        <span className="mb-1 flex justify-between text-xs font-bold text-slate-300">게시 문구(캡션) <span className={text.length > 2200 ? "text-red-400" : "text-slate-500"}>{text.length}/2200</span></span>
        <textarea className={`${INPUT} min-h-28`} value={text} maxLength={2200} placeholder="위에서 인스타 캡션을 생성하면 여기에 채워집니다. 직접 써도 됩니다." onChange={(e) => setText(e.target.value)} />
      </label>

      <label className="flex items-start gap-2 text-xs text-slate-300">
        <input type="checkbox" className="mt-0.5" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>내 인스타그램 계정{status?.username ? ` @${status.username}` : ""}에 이 카드뉴스가 {mode === "now" ? <b>바로 공개 게시</b> : <b>예약 시각에 공개 게시</b>}되는 것을 확인했습니다.</span>
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void submit()} disabled={!ready || !agree || !!busy || count === 0 || !text.trim()} className={BTN_PRIMARY}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "now" ? <Send className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />} {mode === "now" ? "인스타그램에 게시" : "예약하기"}
        </button>
        {busy && <span className="text-xs text-slate-400">{busy}</span>}
      </div>
      {error && <ErrorNote message={error} />}
      {done && (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {done}
          {permalink && <> <a href={permalink} target="_blank" rel="noreferrer" className="font-bold underline">게시물 보기</a></>}
          {" "}<Link href="/admin/autokit/insta/posts" className="font-bold underline">게시글 관리에서 기록 보기</Link>
        </p>
      )}
    </Card>
  );
}
