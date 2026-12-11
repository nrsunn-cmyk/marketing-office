import "server-only";
import { cleanCheckSpots, cleanTrend } from "./checkSpots";
import { createAdminClient } from "@/features/autokit/shared/supabase";
import type { AiProvider } from "@/features/autokit/image/lib/ai/models";
import type { AnalysisRecord, AnalysisSummary, DnaMode, DnaResult, PaletteColor, RefineEntry } from "./types";

export const BUCKET = "autokit-images";
/**
 * 30일 지난 본인 기록·원본을 지운다(원본 프로그램의 매일 정리 대신 보관함을 열 때).
 * shortcut: 보관함을 열지 않으면 남는다, 정기 정리가 꼭 필요해지면 예약 작업으로 옮긴다.
 */
export async function sweepOld(userId: string): Promise<void> {
  const sb = await createAdminClient();
  const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data } = await sb.from("autokit_sda_analyses").select("id, image_path").eq("user_id", userId).lt("created_at", cutoff);
  if (!data?.length) return;
  const { error } = await sb.storage.from(BUCKET).remove(data.map((r) => r.image_path as string));
  if (error) return; // 파일을 못 지웠으면 기록을 남겨 다음에 다시 시도한다
  await sb.from("autokit_sda_analyses").delete().in("id", data.map((r) => r.id as string));
}

export const MAX_ANALYSES = 100;

const SIGN_SECONDS = 6 * 60 * 60;

/** 원본 이미지 서명 주소(버킷은 v1.23부터 비공개). 경로 → 주소 */
export async function signImagePaths(paths: string[]): Promise<Record<string, string>> {
  const list = Array.from(new Set(paths.filter(Boolean)));
  const out: Record<string, string> = {};
  if (!list.length) return out;
  const { data } = await (await createAdminClient()).storage.from(BUCKET).createSignedUrls(list, SIGN_SECONDS);
  for (const r of data ?? []) if (r.path && r.signedUrl) out[r.path] = r.signedUrl;
  return out;
}

/** 화면으로 보낼 기록(원본 이미지 서명 주소 포함) */
export async function toSignedRecord(row: Record<string, unknown>): Promise<AnalysisRecord> {
  return toRecord(row, await signImagePaths([row.image_path as string]));
}

/** DB 행 → 기록. signed가 없으면 imageUrl은 빈 값(서버 안에서만 쓰는 경우) */
export function toRecord(row: Record<string, unknown>, signed: Record<string, string> = {}): AnalysisRecord {
  return {
    id: row.id as string,
    title: row.title as string,
    mode: row.mode as DnaMode,
    guidance: (row.guidance as string) ?? "",
    engine: row.engine as { provider: AiProvider; model: string },
    imageUrl: signed[row.image_path as string] ?? "",
    aspectRatio: (row.aspect_ratio as string) ?? "1:1",
    palette: (row.palette as PaletteColor[]) ?? [],
    result: row.result as DnaResult,
    history: (row.history as RefineEntry[]) ?? [],
    checkSpots: cleanCheckSpots(row.check_spots),
    checkTrend: cleanTrend(row.check_trend),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function toSummary(row: Record<string, unknown>, signed: Record<string, string>): AnalysisSummary {
  return {
    id: row.id as string,
    title: row.title as string,
    mode: row.mode as DnaMode,
    imageUrl: signed[row.image_path as string] ?? "",
    palette: ((row.palette as PaletteColor[]) ?? []).slice(0, 5),
    createdAt: row.created_at as string,
  };
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
