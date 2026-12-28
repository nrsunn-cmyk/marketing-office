/**
 * 백업 폴더가 목록(manifest.json)과 같은지 확인한다(BACKUP-SEAL-01). DB·저장소 접속 없음.
 * 실행: node scripts/backup/check-files.mts <백업 폴더>
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { storedFilePath, type Manifest } from "./common.mts";

const dir = process.argv[2];
const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
if (!Array.isArray(m.files) || !m.dataSqlSha256) throw new Error("백업 목록에 파일 목록이나 data.sql 체크섬이 없습니다");
const problems: string[] = [];
const check = (path: string, sha256: string) => {
  try {
    if (createHash("sha256").update(readFileSync(join(dir, path))).digest("hex") !== sha256) problems.push(`내용이 다름: ${path}`);
  } catch (e) {
    problems.push(`읽을 수 없음: ${path} (${(e as NodeJS.ErrnoException).code})`);
  }
};
check("data.sql", m.dataSqlSha256);
for (const f of m.files) check(join("files", storedFilePath(f)), f.sha256);
if (problems.length > 0) {
  console.error(`백업 폴더가 목록과 다릅니다:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`목록 대조 통과: data.sql 과 파일 ${m.files.length}개`);
