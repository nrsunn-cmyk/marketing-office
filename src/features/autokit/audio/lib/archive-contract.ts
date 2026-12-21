import type { AnalysisResult } from "./types";

export type AudioArchiveMode = AnalysisResult["mode"];

export interface AudioArchiveSummary {
  id: string;
  mode: AudioArchiveMode;
  title: string;
  duration: string;
  genreOrLang: string;
  bpmOrMeta: string;
  summary: string;
  /** 목록에서는 앞 240자, 상세에서는 전문 */
  promptText: string;
  createdAt: string;
}

export interface AudioArchiveDetail extends AudioArchiveSummary {
  result: AnalysisResult;
}

export interface AudioArchiveInput {
  title: string;
  result: AnalysisResult;
  requestId: string;
}
