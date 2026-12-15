"use client";

// 📤 인스타그램 게시(원본 v1.18 즉시 · v1.19 예약 + 게시 기록).
// AUTOKIT-CARDNEWS-01(1단계): 게시·예약은 앱의 autokit_insta_posts·예약 발행과 이어 붙이는 2단계에서 연결한다.
// 지금은 원본 문구·게시 방식·캡션 칸을 그대로 보여 주고, 게시 버튼만 막아 둔다(외부 게시 없음).
import { useEffect, useState } from "react";
import { CalendarClock, Camera, Send } from "lucide-react";
import { useStudio } from "./ProjectProvider";
import { BTN_PRIMARY, Card, INPUT } from "./ui";

export function InstagramPublishPanel() {
  const { project } = useStudio();
  const { pages, caption } = project;
  const [text, setText] = useState(caption?.fullCaption ?? "");
  const [mode, setMode] = useState<"now" | "schedule">("now");
  const count = pages.length;

  // 캡션을 새로 만들면 게시 문구 칸도 따라 바꾼다(직접 고친 뒤에는 그대로 둠)
  useEffect(() => {
    if (caption?.fullCaption && !text) setText(caption.fullCaption);
  }, [caption?.fullCaption]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-100"><Camera className="h-4 w-4 text-pink-400" /> 인스타그램에 올리기</h2>
        <span className="rounded-full bg-slate-500/15 px-2.5 py-0.5 text-[11px] font-bold text-slate-300">2단계에서 연결</span>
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

      <label className="block">
        <span className="mb-1 flex justify-between text-xs font-bold text-slate-300">게시 문구(캡션) <span className={text.length > 2200 ? "text-red-400" : "text-slate-500"}>{text.length}/2200</span></span>
        <textarea className={`${INPUT} min-h-28`} value={text} maxLength={2200} placeholder="위에서 인스타 캡션을 생성하면 여기에 채워집니다. 직접 써도 됩니다." onChange={(e) => setText(e.target.value)} />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled className={BTN_PRIMARY}>
          {mode === "now" ? <Send className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />} {mode === "now" ? "인스타그램에 게시" : "예약하기"}
        </button>
        <span className="text-xs text-slate-400">인스타그램 게시·예약은 2단계에서 연결합니다. 지금은 위에서 PNG·ZIP을 받아 올려 주세요.</span>
      </div>
    </Card>
  );
}
