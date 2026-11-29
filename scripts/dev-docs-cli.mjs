#!/usr/bin/env node
// DEV-DOCS-01 역할 CLI: 각 세션이 자기 기존 Supabase 계정으로 로그인한 세션을 쓴다(별도 토큰 없음).
// 역할은 서버의 프로젝트 멤버 매핑(app.dev_project_members)으로 정해지고, 멤버가 아니면 아무것도 못 한다.
// 할 수 있는 일: 요청 조회(whoami·inbox), 요청 처리 결과 기록(decide: start·done·hold·conflict·reopen), 승인된 색인의 지침 동기화(sync, master·backend).
// 작업 상태 바꾸기·승인·반려는 관리자 화면(/admin/dev-docs)에서만 한다.
//
// 환경 변수(기존 이름 그대로)
//   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY — 앱과 같은 공개 연결값(.env.local)
//   DEV_DOCS_EMAIL, DEV_DOCS_PASSWORD — 그 세션의 기존 앱 계정(가입 허용 명단에 있는 계정). 명령 인자로 넘기지 않는다
//   DEV_DOCS_PROJECT — 프로젝트 ID(없으면 nadaum)
//
// 사용법(예):
//   node scripts/dev-docs-cli.mjs whoami
//   node scripts/dev-docs-cli.mjs inbox
//   node scripts/dev-docs-cli.mjs decide REQ-000003 --action done --evidence "커밋 반영" --commit abc1234 --sha <64자>
//   node scripts/dev-docs-cli.mjs decide REQ-000003 --action conflict --note "2줄 겹침 — 재개: 최신 원문으로 다시 작성" --ranges '[{"start":2,"end":2}]'
//   node scripts/dev-docs-cli.mjs sync [--index docs/dev-management/index.json]
// 쓰기에는 멱등 키(--idem, 없으면 새로 만든다)와 판 번호(--version, 없으면 지금 판을 먼저 읽음)를 보낸다.
// 같은 --idem 으로 다시 보낼 때는 처음과 같은 --version·값을 줘야 처음 결과가 돌아온다(다르면 거절 — 키가 호출자·값에 묶임).
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const CLI_COMMANDS = ["whoami", "inbox", "decide", "sync"];

export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const pos = [];
  const opt = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = rest[i + 1] !== undefined && !rest[i + 1].startsWith("--") ? rest[++i] : "true";
      opt[k] = v;
    } else pos.push(a);
  }
  return { cmd, pos, opt };
}

/** 색인 경로를 저장소 안으로만(.. 나 절대 경로 거절). DB 도 승인된 뿌리로 한 번 더 막는다 */
export function safeRepoPath(p) {
  if (typeof p !== "string" || !p || p.includes("..") || p.startsWith("/") || p.includes("\\") || /^[A-Za-z]:/.test(p)) return null;
  const full = normalize(join(ROOT, p));
  return full.startsWith(ROOT + sep) ? full : null;
}

/** 기존 계정으로 로그인한 Supabase 클라이언트(세션은 이 실행 동안 메모리에만) */
async function client() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const email = process.env.DEV_DOCS_EMAIL;
  const password = process.env.DEV_DOCS_PASSWORD;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL·NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY 가 필요합니다(.env.local 과 같은 값).");
  if (!email || !password) throw new Error("DEV_DOCS_EMAIL·DEV_DOCS_PASSWORD(이 세션의 기존 앱 계정)가 필요합니다.");
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`로그인 실패: ${error.message}`);
  return sb;
}

const project = () => process.env.DEV_DOCS_PROJECT || "nadaum";

async function rpc(sb, fn, args) {
  const { data, error } = await sb.rpc(fn, { p_project: project(), ...args });
  if (error) throw new Error(`${fn} 실패: ${String(error.message).replace(/^\s*[A-Z_]+:\s*(?:[a-zA-Z_]+:\s*)?/, "")}`);
  return data;
}

function sourceVersion() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

async function sync(sb, opt) {
  const indexPath = safeRepoPath(opt.index ?? "docs/dev-management/index.json");
  if (!indexPath) throw new Error("색인 경로가 저장소 밖입니다.");
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  const ver = sourceVersion();
  const out = [];
  for (const d of index.docs ?? []) {
    const full = safeRepoPath(d.path);
    const meta = { path: d.path, layer: d.layer, title: d.title, program: d.program ?? "", role: d.role ?? "", ownerRole: d.ownerRole ?? "", appliesTo: d.appliesTo ?? "", sourceVersion: ver ?? "" };
    let content = null;
    let error = null;
    try {
      if (!full) throw new Error("저장소 밖 경로");
      content = readFileSync(full, "utf8");
    } catch (e) {
      error = `읽기 실패: ${e.code ?? e.message}`;
    }
    const r = await rpc(sb, "dev_cli_sync_doc", { p_doc: error ? { ...meta, error } : { ...meta, content } });
    out.push({ path: d.path, sha256: r.sha256 ? String(r.sha256).slice(0, 12) : null, changed: r.changed, error: r.error });
  }
  return out;
}

async function main() {
  const { cmd, pos, opt } = parseArgs(process.argv.slice(2));
  if (!CLI_COMMANDS.includes(cmd)) {
    console.log(`명령: ${CLI_COMMANDS.join(" | ")} (자세한 예는 파일 머리 주석)`);
    process.exitCode = cmd ? 2 : 0;
    return;
  }
  const sb = await client();
  let r;
  if (cmd === "whoami") r = await rpc(sb, "dev_cli_whoami", {});
  else if (cmd === "inbox") r = await rpc(sb, "dev_cli_inbox", {});
  else if (cmd === "sync") r = await sync(sb, opt);
  else {
    const key = pos[0];
    // 같은 --idem 으로 다시 보낼 때 지금 판을 다시 읽으면 값이 달라져 거절된다(Tester QA-DEV-DOCS-02 O2). 그래서 --idem 에는 --version 이 꼭 있어야 한다
    if (opt.idem !== undefined && opt.version === undefined) throw new Error("--idem 으로 다시 보낼 때는 처음과 같은 --version 도 함께 주세요.");
    let version = opt.version !== undefined ? Number(opt.version) : null;
    if (version === null) {
      const q = (await rpc(sb, "dev_cli_inbox", {})).requests.find((x) => x.key === key);
      if (!q) throw new Error(`${key}: 나에게 온 미처리 요청이 아닙니다.`);
      version = q.version;
    }
    if (!Number.isInteger(version)) throw new Error("--version 은 정수입니다.");
    const extra = {};
    if (opt.commit) extra.commit = opt.commit;
    if (opt.sha) extra.appliedSha = opt.sha;
    if (opt.ranges) extra.ranges = JSON.parse(opt.ranges);
    r = await rpc(sb, "dev_cli_decide_request", {
      p_key: key,
      p_action: opt.action,
      p_expected_version: version,
      p_note: opt.note ?? null,
      p_evidence: opt.evidence ?? null,
      p_extra: extra,
      p_idem: opt.idem ?? randomUUID(),
    });
  }
  console.log(JSON.stringify(r, null, 2));
  // 이 실행의 세션만 끝낸다. 기본(global)은 같은 계정의 브라우저 로그인까지 끊는다(Tester QA-DEV-DOCS-02 D4)
  await sb.auth.signOut({ scope: "local" });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
