import "server-only";
import { NextResponse } from "next/server";
import { checkProgramAccessApi } from "@/features/autokit/shared/access";
import type { AudioArchiveMode, AudioArchiveSummary } from "./archive-contract";

export function archiveError(status: number, code: string, error: string) {
  return NextResponse.json({ error, code }, { status });
}

export async function getArchiveAccess() {
  const access = await checkProgramAccessApi();
  return access.allowed
    ? { ok: true as const, userId: access.user.id }
    : { ok: false as const, response: archiveError(access.status, "NOT_FOUND", access.error) };
}

export const ARCHIVE_TABLE = "autokit_audio_archives";
export const ARCHIVE_COLUMNS = "id, mode, title, duration, genre_or_lang, bpm_or_meta, summary, prompt_text, created_at";

export interface ArchiveRow {
  id: string;
  mode: AudioArchiveMode;
  title: string;
  duration: string;
  genre_or_lang: string;
  bpm_or_meta: string;
  summary: string;
  prompt_text: string;
  created_at: string;
}

export function archiveSummary(row: ArchiveRow): AudioArchiveSummary {
  return {
    id: row.id, mode: row.mode, title: row.title, duration: row.duration,
    genreOrLang: row.genre_or_lang, bpmOrMeta: row.bpm_or_meta, summary: row.summary,
    promptText: row.prompt_text, createdAt: row.created_at,
  };
}
