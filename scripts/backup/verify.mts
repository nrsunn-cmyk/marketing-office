/**
 * 복원 검증 (T20): 백업 목록과 현재 DB·저장소를 비교한다.
 * - 테이블별 행 수 일치 (public·app)
 * - 외래키 고아 행 없음 (모든 public·app 외래키)
 * - 파일이 모두 열리고 체크섬이 DB 기록·백업 목록과 같음
 * - 확정 견적의 항목 합계를 다시 계산해 고정 금액과 같음
 */
import { createHash } from "node:crypto";
import { appCountsSql, checkAppTableCoverage, compareAppCounts, LIST_APP_TABLES_SQL, parseAppCounts } from "./app-tables.mts";
import { BUCKET_POLICY, checkBucketCoverage, LIST_BUCKETS_SQL } from "./buckets.mts";
import { admin, BUCKET, checkTableCoverage, DESIGN_BUCKET, compareCounts, listDbTables, ORPHAN_CHECK_SQL, psql, tableCounts, type Manifest } from "./common.mts";

export async function verify(manifest: Manifest): Promise<void> {
  const sb = admin();
  const problems: string[] = [];

  // BACKUP-P2-TABLES-01: 지금 DB 의 public 표가 모두 백업 목록에 있는지(누락이면 바로 실패), 있는 표만 센다
  let tables: string[];
  let appTables: string[];
  const names = (sql: string) => psql(sql).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  try {
    tables = checkTableCoverage(listDbTables());
    appTables = checkAppTableCoverage(names(LIST_APP_TABLES_SQL));
    checkBucketCoverage(names(LIST_BUCKETS_SQL));
  } catch (e) {
    throw new Error(`복원 검증 실패:\n- 표 목록 대조: ${(e as Error).message}`);
  }
  const counts = await tableCounts(sb, tables);
  const compared = compareCounts(manifest, counts);
  problems.push(...compared.problems);
  if (compared.warning) console.warn(compared.warning);
  const app = compareAppCounts(manifest.appCounts, parseAppCounts(psql(appCountsSql(appTables))));
  problems.push(...app.problems);
  if (app.warning) console.warn(app.warning);

  try {
    psql(ORPHAN_CHECK_SQL);
  } catch (e) {
    problems.push(`외래키 고아 행: ${(e as Error).message.slice(0, 500)}`);
  }

  const { data: assets } = await sb.from("source_assets").select("object_key, checksum_sha256").eq("kind", "file").eq("upload_status", "stored");
  const dbSum = new Map((assets ?? []).map((a) => [a.object_key as string, a.checksum_sha256 as string]));
  // 디자인 자산(P3-c): 판 ↔ 백업 파일 1:1(판이 가리키는 파일이 모두 백업에 있고, sha256 이 판에 적힌 값과 같다)
  const designSum = new Map<string, string>();
  if (tables.includes("design_asset_versions")) {
    const { data: dv } = await sb.from("design_asset_versions").select("storage_key, sha256");
    for (const v of dv ?? []) designSum.set(v.storage_key as string, v.sha256 as string);
    const backedUp = new Set(manifest.files.filter((f) => f.bucket === DESIGN_BUCKET).map((f) => f.key));
    for (const k of designSum.keys()) if (!backedUp.has(k)) problems.push(`디자인 자산 파일이 백업에 없음: ${k}`);
  }
  for (const f of manifest.files) {
    const bucket = f.bucket ?? BUCKET;
    const { data, error } = await sb.storage.from(bucket).download(f.key);
    if (error || !data) {
      problems.push(`파일 열기 실패: ${bucket}/${f.key}`);
      continue;
    }
    const sha = createHash("sha256").update(Buffer.from(await data.arrayBuffer())).digest("hex");
    // DB 에 sha 를 적는 버킷은 DB 값과도 맞춘다. 통째로 받는 버킷(BUCKET_POLICY all)은 백업 목록 값과만 맞춘다
    const dbSha = bucket === DESIGN_BUCKET ? designSum.get(f.key) : bucket === BUCKET ? dbSum.get(f.key) : BUCKET_POLICY[bucket]?.backup === "all" ? f.sha256 : undefined;
    if (sha !== f.sha256 || sha !== dbSha) problems.push(`파일 체크섬 불일치: ${bucket}/${f.key}`);
  }

  // 확정 견적 금액을 항목에서 다시 계산 (앱 코드와 독립적으로 DB 안에서 같은 규칙으로)
  const mismatches = psql(`
    with l as (
      select qi.quote_version_id,
             sum(app.round_half_up_div(qi.quantity_hundredths::numeric * qi.unit_price_won, 100)) as s,
             bool_and(app.round_half_up_div(qi.quantity_hundredths::numeric * qi.unit_price_won, 100) = qi.line_amount_won) as lines_ok
        from quote_items qi group by 1
    ), c as (
      select qv.id, qv.subtotal_won, qv.tax_won, qv.total_won, l.lines_ok,
             case when qv.tax_mode = 'INCLUSIVE' then app.round_half_up_div(l.s * 10000, 10000 + qv.tax_rate_bp) else l.s end as sub,
             case when qv.tax_mode = 'INCLUSIVE' then l.s else l.s + case when qv.tax_mode = 'EXCLUSIVE' then app.round_half_up_div(l.s * qv.tax_rate_bp, 10000) else 0 end end as total
        from quote_versions qv join l on l.quote_version_id = qv.id
    )
    select count(*) from c where not lines_ok or sub <> subtotal_won or total <> total_won or total - sub <> tax_won;`).trim();
  if (mismatches !== "0") problems.push(`견적 금액 불일치 ${mismatches}건`);
  const { data: qvs } = await sb.from("quote_versions").select("total_won");
  const total = (qvs ?? []).reduce((s, q) => s + Number(q.total_won), 0);
  if (total !== manifest.quoteTotalWon) problems.push(`확정 견적 총액 불일치: 백업 ${manifest.quoteTotalWon} / 복원 ${total}`);

  if (problems.length > 0) {
    throw new Error(`복원 검증 실패:\n- ${problems.join("\n- ")}`);
  }
  console.log(
    `검증 통과: 테이블 ${Object.keys(manifest.counts).length}개와 app 표 ${Object.keys(manifest.appCounts ?? {}).length}개 행 수 일치(지금 DB 표 ${Object.keys(counts).length}개${compared.warning ? ", 예전 목록 백업 경고 있음" : ""}), 외래키 고아 행 0, 파일 ${manifest.files.length}개 체크섬 일치, 확정 견적 ${qvs?.length ?? 0}건 금액 재계산 일치`,
  );
}
