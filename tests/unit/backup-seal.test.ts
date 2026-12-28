import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** BACKUP-SEAL-01: 실제 gpg·tar 로 합성 백업 폴더를 암호화하고 다시 푼다. 운영 접속 없음. 도구가 없으면 건너뛴다. */
const hasTools = spawnSync("bash", ["-c", "command -v gpg && command -v tar && command -v node"]).status === 0;
const PASS = "합성 암호 $HOME `x` 1234";
const posix = (p: string) => p.replace(/\\/g, "/");

let dir: string, src: string, dest: string, envFile: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "backup-seal-"));
  src = join(dir, "raw");
  dest = join(dir, "외장 장치");
  envFile = join(dir, "env");
  mkdirSync(join(src, "files", "a b"), { recursive: true });
  mkdirSync(dest);
  writeFileSync(join(src, "data.sql"), "-- 고객 자료 표식 SYNTH-ROW\n");
  writeFileSync(join(src, "files", "a b", "그림.png"), Buffer.from([0, 255, 10, 13, 0]));
  const sha = (p: string) => createHash("sha256").update(readFileSync(join(src, p))).digest("hex");
  writeFileSync(join(src, "manifest.json"), JSON.stringify({ dataSqlSha256: sha("data.sql"), files: [{ key: "a b/그림.png", sha256: sha("files/a b/그림.png") }] }));
  writeFileSync(envFile, `BACKUP_PASSPHRASE='${PASS}'\n`);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const seal = (to = dest, path = "") =>
  spawnSync("bash", ["-c", `${path}exec bash scripts/backup/seal.sh "$1" "$2"`, "sh", posix(src), posix(to)], {
    encoding: "utf8",
    env: { ...process.env, ENV_FILE: posix(envFile) },
  });

describe.skipIf(!hasTools)("백업 암호화 보관(seal.sh)", () => {
  it("암호 파일 하나를 만들고, 원본 폴더를 지우고, 같은 암호로 그대로 풀린다", () => {
    const old = join(dest, "nadaum-backup-20260101-000000.tar.gpg");
    writeFileSync(old, "x");
    utimesSync(old, new Date("2026-01-01"), new Date("2026-01-01"));
    const r = seal();
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(src)).toBe(false);
    expect(r.stdout + r.stderr).not.toContain(PASS);
    expect(r.stdout).toContain("nadaum-backup-20260101-000000");
    expect(existsSync(old)).toBe(true); // 오래된 것은 알리기만 한다

    const made = readdirSync(dest).filter((n) => !n.includes("20260101"));
    expect(made).toHaveLength(1);
    expect(readFileSync(join(dest, made[0])).includes("SYNTH-ROW")).toBe(false);

    const back = join(dir, "back");
    mkdirSync(back);
    const open = (pass: string) =>
      spawnSync("bash", ["-c", 'set -o pipefail; gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 3 -d "$1" 3<<<"$PW" | tar -xf - -C "$2"', "sh", posix(join(dest, made[0])), posix(back)], {
        env: { ...process.env, PW: pass },
      }).status;
    expect(open("wrong-passphrase")).not.toBe(0);
    expect(open(PASS)).toBe(0);
    expect(readFileSync(join(back, "data.sql"), "utf8")).toContain("SYNTH-ROW");
    expect([...readFileSync(join(back, "files", "a b", "그림.png"))]).toEqual([0, 255, 10, 13, 0]);
  }, 60_000);

  it.each([
    ["암호가 짧으면", () => writeFileSync(envFile, "BACKUP_PASSPHRASE=short\n"), () => dest],
    ["백업이 완성되지 않았으면", () => rmSync(join(src, "manifest.json")), () => dest],
    ["외장 장치가 없으면", () => {}, () => join(dir, "없는 폴더")],
    ["보관 폴더가 백업 폴더 안이면", () => {}, () => join(src, "files")],
    ["보관 폴더가 백업 폴더 안으로 연결된 폴더면", () => symlinkSync(join(src, "files"), join(dir, "link"), "junction"), () => join(dir, "link")],
    ["백업 폴더 안에 밖으로 연결된 폴더가 있으면", () => symlinkSync(dest, join(src, "files", "out"), "junction"), () => dest],
    ["목록에 있는 파일이 없으면", () => rmSync(join(src, "files", "a b", "그림.png")), () => dest],
    ["목록에 있는 파일 내용이 다르면", () => writeFileSync(join(src, "files", "a b", "그림.png"), "x"), () => dest],
    ["data.sql 이 잘렸으면", () => writeFileSync(join(src, "data.sql"), "--"), () => dest],
    ["목록에 data.sql 체크섬이 없으면", () => writeFileSync(join(src, "manifest.json"), '{"files":[]}'), () => dest],
  ])("%s 멈추고 원본을 그대로 둔다", (_name, prepare, to) => {
    prepare();
    expect(seal(to()).status).toBe(1);
    expect(existsSync(join(src, "data.sql"))).toBe(true);
    expect(readdirSync(dest)).toEqual([]);
  }, 60_000);

  it("경로 비교로 못 알아본 연결이어도 지우기 직전에 알아채고 원본을 되돌린다", () => {
    symlinkSync(join(src, "files"), join(dir, "link"), "junction");
    // 가짜 pwd: 연결을 풀지 않은 경로를 돌려주어 앞의 경로 비교를 통과시킨다
    const r = seal(join(dir, "link"), "pwd() { builtin pwd -L; }; export -f pwd; ");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("이어져 있습니다");
    expect(existsSync(join(src, "data.sql"))).toBe(true);
    expect(existsSync(join(src, "files", "a b", "그림.png"))).toBe(true);
  }, 60_000);

  it("같은 이름의 암호 파일이 이미 있으면 덮어쓰지 않고 원본도 그대로 둔다", () => {
    const old = join(dest, "nadaum-backup-20261228-120000.tar.gpg");
    writeFileSync(old, "먼저 만든 백업");
    const r = seal(dest, "date() { echo 20261228-120000; }; export -f date; ");
    expect(r.status).toBe(1);
    expect(readFileSync(old, "utf8")).toBe("먼저 만든 백업");
    expect(readdirSync(dest)).toHaveLength(1);
    expect(existsSync(join(src, "data.sql"))).toBe(true);
  }, 60_000);

  it("암호화 뒤 대조가 어긋나면 원본을 지우지 않고 암호 파일도 남기지 않는다", () => {
    // 가짜 tar: 묶기는 진짜로 하고 대조(-df)만 실패시킨다
    const bin = join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "tar"), '#!/bin/sh\ncase "$*" in *-df*) cat >/dev/null; exit 1;; esac\nexec /usr/bin/tar "$@"\n', { mode: 0o755 });
    const r = seal(dest, `PATH="$(cd '${posix(bin)}' && pwd):$PATH"; `);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("원본과 다릅니다");
    expect(existsSync(join(src, "data.sql"))).toBe(true);
    expect(readdirSync(dest)).toEqual([]);
  }, 60_000);
});
