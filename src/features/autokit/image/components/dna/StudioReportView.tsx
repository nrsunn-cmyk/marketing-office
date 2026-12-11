"use client";

import React from "react";
import type { AnalysisRecord, Fact } from "@/features/autokit/image/lib/dna/types";
import { CopyButton } from "./ui";
import { imageStudioLink } from "@/features/autokit/image/lib/dna/studioLink";

interface StudioReportViewProps {
  record: AnalysisRecord;
  isDark?: boolean;
}

function SectionContent({ html, fallback }: { html?: string; fallback: Fact[] }) {
  if (html) {
    return (
      <div
        className="text-xs leading-relaxed space-y-1.5 [&_ul]:space-y-1 [&_li]:flex [&_li]:items-start [&_li]:gap-1.5 [&_strong]:font-bold [&_b]:font-bold"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  return (
    <ul className="space-y-1 text-xs">
      {fallback.map((f, i) => (
        <li key={i} className="flex items-start gap-1.5">
          <span className="text-cyan-400 select-none">•</span>
          <div>
            {f.label && <strong className="font-bold mr-1">{f.label}:</strong>}
            <span>{f.text}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function cleanTitle(val?: string): string {
  if (!val) return "";
  return val
    .replace(/<[^>]+>/g, " ")
    .replace(/^EN\s*:\s*/i, "")
    .replace(/^KR\s*:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 원본 스크린샷 1:1 매칭:
 * - EN/KR 볼드 이탤릭 타이틀
 * - 구조적 청사진 (↗)
 * - 스타일 분석 (ⓘ)
 * - 프로의 활용 팁 (⚡)
 * - 마스터 프롬프트 (EN) & (KO)
 */
export function StudioReportView({ record, isDark = false }: StudioReportViewProps) {
  const r = record.result;

  const cardBg = isDark ? "bg-[#0b1329] border-slate-800 text-slate-100" : "bg-white border-slate-200/90 text-slate-900 shadow-xs";
  const innerBoxBg = isDark ? "bg-[#080d1e]/80 border-slate-800/60" : "bg-slate-50/70 border-slate-200/90";
  const promptBoxBg = "bg-slate-950 border-slate-800 text-slate-100";

  // HTML 태그 정제 및 듀얼 타이틀 안전 분리
  let parsedEn = cleanTitle(r.titleEn);
  let parsedKo = cleanTitle(r.titleKo);

  if (r.symbolicTitle) {
    const raw = r.symbolicTitle;
    const enMatch = raw.match(/(?:<strong>)?\s*EN\s*(?:<\/strong>)?\s*:\s*([^<]+)/i);
    const krMatch = raw.match(/(?:<strong>)?\s*KR\s*(?:<\/strong>)?\s*:\s*([^<]+)/i);
    if (enMatch && enMatch[1]) parsedEn = cleanTitle(enMatch[1]);
    if (krMatch && krMatch[1]) parsedKo = cleanTitle(krMatch[1]);
    if (!parsedEn) parsedEn = cleanTitle(raw);
  }

  const finalEn = parsedEn || cleanTitle(record.title) || "STYLE BLUEPRINT";
  const finalKo = parsedKo || cleanTitle(record.title) || "스타일 블루프린트";

  return (
    <div className={`rounded-xl border p-5 transition-colors space-y-5 ${cardBg}`}>
      {/* 1. 볼드 타이틀 영역 */}
      <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
        <span className="text-2xl mt-0.5 text-cyan-600">📄</span>
        <div className="min-w-0 flex-1">
          <h1
            className={`text-lg sm:text-xl font-black italic tracking-wide uppercase ${
              isDark ? "text-cyan-400" : "text-cyan-700"
            }`}
          >
            EN: {finalEn}
          </h1>
          <h2 className={`text-base sm:text-lg font-bold italic tracking-normal mt-0.5 ${isDark ? "text-slate-200" : "text-slate-900"}`}>
            KR: {finalKo}
          </h2>
        </div>
      </div>

      {/* 2. 구조적 청사진 */}
      <div className={`rounded-xl border p-4 space-y-2 ${innerBoxBg}`}>
        <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-700 uppercase tracking-wide">
          <span>↗</span>
          <span>구조적 청사진</span>
        </div>
        <div className={isDark ? "text-slate-200" : "text-slate-800"}>
          <SectionContent html={r.structuralBlueprintHtml} fallback={r.structure} />
        </div>
      </div>

      {/* 3. 스타일 분석 */}
      <div className={`rounded-xl border p-4 space-y-2 ${innerBoxBg}`}>
        <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 uppercase tracking-wide">
          <span>ⓘ</span>
          <span>스타일 분석</span>
        </div>
        <div className={isDark ? "text-slate-200" : "text-slate-800"}>
          <SectionContent html={r.styleAnalysisHtml} fallback={r.style} />
        </div>
      </div>

      {/* 4. 프로의 활용 팁 */}
      <div className={`rounded-xl border p-4 space-y-2 ${isDark ? innerBoxBg : "bg-amber-50/40 border-amber-200/70"}`}>
        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 uppercase tracking-wide">
          <span>⚡</span>
          <span>프로의 활용 팁</span>
        </div>
        <div className={isDark ? "text-slate-200" : "text-slate-800"}>
          <SectionContent html={r.usageTipsHtml} fallback={r.tips} />
        </div>
      </div>

      {/* 5. 마스터 프롬프트 (EN) */}
      <div className={`rounded-xl border overflow-hidden shadow-xs ${promptBoxBg}`}>
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800 bg-black/40">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold tracking-wider text-cyan-400 uppercase">
              마스터 프롬프트 (EN)
            </span>
            {r.masterPromptEn.includes("[첨부 이미지]") && (
              <span className="rounded-full bg-cyan-950/90 text-cyan-300 border border-cyan-800/80 px-2 py-0.5 text-[10px] font-bold">
                🖼️ [첨부 이미지] 참조 모드
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {imageStudioLink(r.masterPromptEn) && (
              <a
                href={imageStudioLink(r.masterPromptEn)!}
                target="_blank"
                rel="noopener noreferrer"
                title="이 프롬프트를 AI 이미지 스튜디오 프롬프트 칸에 채워 엽니다 — 엔진·모델을 고른 뒤 직접 [생성]을 누르세요"
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-500/20 transition"
              >
                <span aria-hidden>🎨</span>
                <span>이미지 스튜디오에서 생성</span>
              </a>
            )}
            <CopyButton text={r.masterPromptEn} />
          </div>
        </div>
        <p className="p-4 text-xs font-mono leading-relaxed whitespace-pre-wrap select-all text-slate-200">
          {r.masterPromptEn}
        </p>
        {r.masterPromptEn.includes("[첨부 이미지]") && (
          <div className="px-4 py-2 border-t border-slate-800/60 bg-cyan-950/30 text-[11px] text-cyan-300/90">
            💡 <strong>활용 팁:</strong> AI 이미지 생성기(Midjourney, Gemini, ChatGPT 등)에 프롬프트 입력 시 <strong>원본 사진을 파일로 함께 첨부</strong>하세요.
          </div>
        )}
      </div>

      {/* 6. 마스터 프롬프트 (KO) */}
      <div className={`rounded-xl border overflow-hidden shadow-xs ${promptBoxBg}`}>
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800 bg-black/40">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold tracking-wider text-cyan-400 uppercase">
              마스터 프롬프트 (KO)
            </span>
            {r.masterPromptKo.includes("[첨부 이미지]") && (
              <span className="rounded-full bg-cyan-950/90 text-cyan-300 border border-cyan-800/80 px-2 py-0.5 text-[10px] font-bold">
                🖼️ [첨부 이미지] 참조 모드
              </span>
            )}
          </div>
          <CopyButton text={r.masterPromptKo} />
        </div>
        <p className="p-4 text-xs font-mono leading-relaxed whitespace-pre-wrap select-all text-slate-200">
          {r.masterPromptKo}
        </p>
        {r.masterPromptKo.includes("[첨부 이미지]") && (
          <div className="px-4 py-2 border-t border-slate-800/60 bg-cyan-950/30 text-[11px] text-cyan-300/90">
            💡 <strong>활용 팁:</strong> AI 이미지 생성기에 프롬프트 입력 시 <strong>원본 사진을 파일로 함께 첨부</strong>하세요.
          </div>
        )}
      </div>
    </div>
  );
}
