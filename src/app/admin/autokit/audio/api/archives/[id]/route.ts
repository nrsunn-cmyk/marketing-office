import { NextResponse } from "next/server";
import { createClient } from "@/features/autokit/shared/supabase";
import { ARCHIVE_UUID } from "@/features/autokit/audio/lib/archive-input";
import { archiveError, archiveSummary, ARCHIVE_COLUMNS, ARCHIVE_TABLE, getArchiveAccess, type ArchiveRow } from "@/features/autokit/audio/lib/archive-server";
import type { AnalysisResult } from "@/features/autokit/audio/lib/types";

type RouteContext = { params: Promise<{ id: string }> };
const notFound = () => archiveError(404, "NOT_FOUND", "보관한 분석 결과를 찾을 수 없습니다.");

export async function GET(_request: Request, context: RouteContext) {
  const access = await getArchiveAccess();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!ARCHIVE_UUID.test(id)) return notFound();

  const db = await createClient();
  const { data, error } = await db.from(ARCHIVE_TABLE).select(`${ARCHIVE_COLUMNS}, result_json`)
    .eq("id", id).eq("user_id", access.userId).maybeSingle<ArchiveRow & { result_json: AnalysisResult }>();
  if (error) return archiveError(500, "READ_FAILED", "분석 결과를 불러오지 못했습니다.");
  if (!data) return notFound();
  return NextResponse.json({ item: { ...archiveSummary(data), result: data.result_json } });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const access = await getArchiveAccess();
  if (!access.ok) return access.response;
  const { id } = await context.params;
  if (!ARCHIVE_UUID.test(id)) return notFound();

  const db = await createClient();
  const { data, error } = await db.from(ARCHIVE_TABLE).delete().eq("id", id)
    .eq("user_id", access.userId).select("id").maybeSingle();
  if (error) return archiveError(500, "DELETE_FAILED", "분석 결과를 삭제하지 못했습니다.");
  if (!data) return notFound();
  return new NextResponse(null, { status: 204 });
}
