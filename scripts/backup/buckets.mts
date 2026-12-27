/**
 * BACKUP-POST-IMAGES-01: 저장소 버킷마다 백업에 넣는지, 뺀다면 왜인지 한곳에 적는다.
 * 새 버킷이 생겼는데 여기 없으면 백업·검증이 멈춘다(표 목록 검사와 같은 방식). 시험(tests/unit/backup-buckets.test.ts)이 migration 과도 맞춘다.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** rows: DB 기록(크기·sha)을 보고 받는다(backup.mts 의 기존 방식). all: 버킷 전체를 목록으로 훑어 받고 sha 를 계산한다. skip: 받지 않는다 */
export type BucketPolicy = { backup: "rows" | "all" | "skip"; why: string };

export const BUCKET_POLICY: Record<string, BucketPolicy> = {
  "source-assets": { backup: "rows", why: "자료 파일. source_assets 의 체크섬과 맞춰 받는다" },
  "design-assets": { backup: "rows", why: "디자인 자산. design_asset_versions 의 크기·sha256 과 맞춰 받는다" },
  "autokit-post-images": {
    backup: "all",
    why: "자동화 도구 글 그림. 인스타(<uid>/insta/)·블로그(<uid>/blog/)는 지우는 규칙이 없는 영구 자료, 쓰레드(<uid>/)는 30일 정리 뒤 남은 것. 크기·sha 를 적는 DB 칸이 없어 받을 때 계산한다",
  },
  "autokit-images": {
    backup: "all",
    why: "이미지 분석 원본. 30일 지나면 지우는 임시 파일이지만 주인님 결정(2026-12-14, BACKUP-BUCKETS-02)으로 백업 시점에 남은 것을 받는다. 복원 뒤에도 30일 정리 규칙이 그대로 지운다",
  },
  "autokit-wp-images": {
    backup: "all",
    why: "워드프레스·구글 블로그 원고 그림. 미발행 30일·발행 1년 뒤 정리 규칙이 지우고, 남은 것을 받는다. 크기·sha 를 적는 DB 칸이 없어 받을 때 계산한다",
  },
  "autokit-cardnews-images": {
    backup: "all",
    why: "카드뉴스 배경 이미지(AI·무료 사진). 프로젝트를 지우거나 이력에서 밀려나면 앱이 지우고, 남은 것은 프로젝트가 쓰는 영구 자료. 크기·sha 를 적는 DB 칸이 없어 받을 때 계산한다",
  },
  "video-files": { backup: "skip", why: "영상 원본. Master 결정 ⑥: 메타만 백업하고 원본은 주인님이 따로 보관한다" },
  "client-progress": { backup: "all", why: "고객 진행 파일. 주인님 결정(2026-12-14, BACKUP-BUCKETS-02)으로 통째로 받는다. 크기·sha 를 적는 DB 칸이 없어 받을 때 계산한다" },
  "public-cases": { backup: "all", why: "공개 사례 그림. app.public_cases 의 cover_key·gallery 가 가리킨다. 크기·sha 를 적는 DB 칸이 없어 받을 때 계산한다(BACKUP-APP-01)" },
};

export const LIST_BUCKETS_SQL = "select id from storage.buckets order by 1;";

/** DB 에 있는데 정책에 없는 버킷이 있으면 멈춘다. 정책에 있는데 DB 에 없는 것은 괜찮다(아직 그 migration 전인 DB) */
export function checkBucketCoverage(dbBuckets: readonly string[]): void {
  const unknown = dbBuckets.filter((b) => !(b in BUCKET_POLICY));
  if (unknown.length > 0) {
    throw new Error(`백업 정책에 없는 저장소 버킷이 있습니다: ${unknown.join(", ")}. scripts/backup/buckets.mts 의 BUCKET_POLICY 에 받을지·뺄지와 이유를 적은 뒤 다시 실행하세요.`);
  }
}

export const bucketsToCopyWhole = (dbBuckets: readonly string[]) => dbBuckets.filter((b) => BUCKET_POLICY[b]?.backup === "all");

export interface ListedObject {
  key: string;
  mime: string;
}

/** 버킷 안 모든 파일(하위 폴더까지). 저장소 목록은 폴더를 id 없는 항목으로 돌려준다 */
export async function listAllObjects(sb: SupabaseClient, bucket: string, prefix = ""): Promise<ListedObject[]> {
  const out: ListedObject[] = [];
  const page = 1000;
  for (let offset = 0; ; offset += page) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: page, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`저장소 목록 실패: ${bucket}/${prefix}: ${error.message}`);
    for (const e of data ?? []) {
      const key = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.id === null) out.push(...(await listAllObjects(sb, bucket, key)));
      else out.push({ key, mime: String((e.metadata as { mimetype?: unknown } | null)?.mimetype ?? "application/octet-stream") });
    }
    if ((data ?? []).length < page) return out;
  }
}
