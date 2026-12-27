import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { BUCKET_POLICY, bucketsToCopyWhole, checkBucketCoverage, listAllObjects } from "../../scripts/backup/buckets.mts";

/** BACKUP-POST-IMAGES-01: migration 이 만드는 저장소 버킷마다 백업 정책(받기·빼기와 이유)이 있는지 */
const MIGRATIONS = join(import.meta.dirname, "..", "..", "supabase", "migrations");

function bucketsFromMigrations(): Set<string> {
  const out = new Set<string>();
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql"))) {
    const sql = readFileSync(join(MIGRATIONS, f), "utf8").replace(/--.*$/gm, "");
    for (const m of sql.matchAll(/insert\s+into\s+storage\.buckets\s*\([^)]*\)\s*values\s*\(\s*'([a-z0-9-]+)'/gi)) out.add(m[1]);
  }
  return out;
}

describe("버킷 백업 정책 = migration 버킷", () => {
  const created = bucketsFromMigrations();
  it("migration 버킷을 찾는다(정규식이 깨지면 빈 목록이 되어 아래 시험이 헛통과하지 않게)", () => {
    expect(created.has("source-assets")).toBe(true);
    expect(created.size).toBeGreaterThanOrEqual(7);
  });
  it("모든 버킷에 정책이 있고, 정책에만 있는 버킷은 없다", () => {
    expect([...created].sort()).toEqual(Object.keys(BUCKET_POLICY).sort());
  });
  it("뺀 버킷에는 이유가 적혀 있다", () => {
    for (const [b, p] of Object.entries(BUCKET_POLICY)) expect(p.why.length, b).toBeGreaterThan(10);
  });
  it("글 그림·분석 원본·고객 진행 파일·공개 사례 그림은 통째로 받고, 영상 원본은 뺀다(BACKUP-BUCKETS-02, BACKUP-APP-01)", () => {
    for (const b of ["autokit-post-images", "autokit-images", "client-progress", "public-cases"]) expect(BUCKET_POLICY[b].backup, b).toBe("all");
    expect(BUCKET_POLICY["video-files"].backup).toBe("skip");
    expect(bucketsToCopyWhole(["source-assets", "autokit-post-images", "autokit-images", "client-progress", "video-files", "public-cases"])).toEqual(["autokit-post-images", "autokit-images", "client-progress", "public-cases"]);
  });
});

describe("checkBucketCoverage", () => {
  it("정책에 없는 버킷이 DB 에 있으면 멈춘다", () => {
    expect(() => checkBucketCoverage(["source-assets", "new-bucket"])).toThrow(/new-bucket/);
  });
  it("아직 그 migration 전인 DB(정책에만 있는 버킷)는 통과", () => {
    expect(() => checkBucketCoverage(["source-assets"])).not.toThrow();
  });
});

describe("listAllObjects", () => {
  // 폴더는 id 가 null 인 항목으로 온다. 한 쪽 1000개를 넘기면 다음 쪽을 읽는다
  const tree: Record<string, { name: string; id: string | null; metadata: { mimetype?: string } | null }[]> = {
    "": [{ name: "u1", id: null, metadata: null }],
    u1: [
      { name: "insta", id: null, metadata: null },
      { name: "t.png", id: "1", metadata: { mimetype: "image/png" } },
    ],
    "u1/insta": Array.from({ length: 1001 }, (_, i) => ({ name: `c${String(i).padStart(4, "0")}.jpg`, id: `i${i}`, metadata: { mimetype: "image/jpeg" } })),
  };
  const sb = {
    storage: {
      from: () => ({
        list: async (prefix: string, o: { limit: number; offset: number }) => ({ data: (tree[prefix] ?? []).slice(o.offset, o.offset + o.limit), error: null }),
      }),
    },
  } as unknown as SupabaseClient;

  it("하위 폴더와 다음 쪽까지 모두 찾고 형식을 지킨다", async () => {
    const all = await listAllObjects(sb, "autokit-post-images");
    expect(all).toHaveLength(1002);
    expect(all.find((o) => o.key === "u1/t.png")?.mime).toBe("image/png");
    expect(all.find((o) => o.key === "u1/insta/c1000.jpg")?.mime).toBe("image/jpeg");
  });
});
