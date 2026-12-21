"use client";

import type { AnalysisResult } from "./types";

const endpoint = "/admin/autokit/audio/api/archives";
export const audioVaultHref = "/admin/autokit/audio/vault";
export type ArchiveMode = AnalysisResult["mode"];
export type ArchiveItem = {
  id: string;
  mode: ArchiveMode;
  title: string;
  duration: string | null;
  genreOrLang: string | null;
  bpmOrMeta: string | null;
  summary: string | null;
  promptText: string;
  createdAt: string;
};
export type ArchiveDetail = ArchiveItem & { result: AnalysisResult };
export const archivePageSize = 30;

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { ...options, cache: "no-store" });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof body?.error === "string" ? body.error : "보관함 요청에 실패했습니다. 다시 시도해 주세요.";
    throw new Error(message);
  }
  if (body === null && response.status !== 204) throw new Error("보관함 응답을 읽지 못했습니다.");
  return body as T;
}

export const audioArchives = {
  list(mode: ArchiveMode | "all", search: string, offset: number, signal: AbortSignal) {
    const query = new URLSearchParams({ limit: String(archivePageSize), offset: String(offset) });
    if (mode !== "all") query.set("mode", mode);
    if (search.trim()) query.set("q", search.trim());
    return request<{ items: ArchiveItem[]; total: number }>(`${endpoint}?${query}`, { signal });
  },
  detail(id: string, signal?: AbortSignal) {
    return request<{ item: ArchiveDetail }>(`${endpoint}/${encodeURIComponent(id)}`, { signal });
  },
  remove(id: string) {
    return request<null>(`${endpoint}/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  save(title: string, result: AnalysisResult, submissionId: string) {
    return request<{ item: ArchiveItem; duplicate: boolean }>(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, result, requestId: submissionId }),
    });
  },
};
