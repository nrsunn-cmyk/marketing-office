import { isDeepStrictEqual } from "node:util";
import { NextResponse } from "next/server";
import { createClient } from "@/features/autokit/shared/supabase";
import { archiveError, archiveSummary, ARCHIVE_COLUMNS, ARCHIVE_TABLE, getArchiveAccess, type ArchiveRow } from "@/features/autokit/audio/lib/archive-server";
import { ArchiveInputError, readArchiveInput, summarizeArchive } from "@/features/autokit/audio/lib/archive-input";

export async function GET(request: Request) {
  const access = await getArchiveAccess();
  if (!access.ok) return access.response;

  const params = new URL(request.url).searchParams;
  const mode = params.get("mode");
  const query = (params.get("q") ?? "").trim();
  const limit = Number(params.get("limit") ?? 30);
  const offset = Number(params.get("offset") ?? 0);
  if ((mode && !["all", "music", "speech"].includes(mode))
      || query.length > 120 || query.includes("\u0000")
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 100
      || !Number.isSafeInteger(offset) || offset < 0 || offset > 2147483547) {
    return archiveError(400, "INVALID_INPUT", "검색 조건을 확인해 주세요.");
  }
  const db = await createClient();
  const { data, count, error } = await db
    .rpc("autokit_list_audio_archives", { p_mode: mode === "music" || mode === "speech" ? mode : null, p_query: query }, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1)
    .overrideTypes<ArchiveRow[], { merge: false }>();
  if (error && error.code !== "PGRST103") return archiveError(500, "LIST_FAILED", "보관함을 불러오지 못했습니다.");
  if (error?.code === "PGRST103") return NextResponse.json({ items: [], total: count ?? 0 });
  if (!Array.isArray(data)) return archiveError(500, "LIST_FAILED", "보관함을 불러오지 못했습니다.");
  return NextResponse.json({ items: data.map(archiveSummary), total: count ?? 0 });
}

export async function POST(request: Request) {
  const access = await getArchiveAccess();
  if (!access.ok) return access.response;
  try {
    const { result, requestId, title } = await readArchiveInput(request);
    const preview = summarizeArchive(result);
    if (Buffer.byteLength(preview.prompt_text, "utf8") > 1048576) {
      return archiveError(413, "PAYLOAD_TOO_LARGE", "생성된 프롬프트 또는 회의록이 너무 큽니다.");
    }

    const db = await createClient();
    const { data: inserted, error } = await db.from(ARCHIVE_TABLE)
      .upsert({
        user_id: access.userId, request_id: requestId, mode: result.mode,
        title, result_json: result, ...preview,
      }, { onConflict: "user_id,request_id", ignoreDuplicates: true })
      .select(ARCHIVE_COLUMNS).maybeSingle<ArchiveRow>();
    if (error) return archiveError(500, "SAVE_FAILED", "분석 결과를 저장하지 못했습니다.");
    if (inserted) return NextResponse.json({ item: archiveSummary(inserted), duplicate: false }, { status: 201 });

    const { data: existing, error: readError } = await db.from(ARCHIVE_TABLE)
      .select(`${ARCHIVE_COLUMNS}, result_json`).eq("user_id", access.userId)
      .eq("request_id", requestId).maybeSingle<ArchiveRow & { result_json: unknown }>();
    if (readError || !existing) return archiveError(500, "SAVE_FAILED", "저장한 결과를 확인하지 못했습니다. 다시 시도해 주세요.");
    if (existing.title !== title || !isDeepStrictEqual(existing.result_json, result)) {
      return archiveError(409, "REQUEST_CONFLICT", "이미 다른 분석 결과에 사용된 저장 요청입니다.");
    }
    return NextResponse.json({ item: archiveSummary(existing), duplicate: true });
  } catch (error) {
    if (error instanceof ArchiveInputError) {
      return archiveError(error.status, error.status === 413 ? "PAYLOAD_TOO_LARGE" : "INVALID_INPUT", error.message);
    }
    return archiveError(500, "SAVE_FAILED", "분석 결과를 저장하지 못했습니다.");
  }
}
