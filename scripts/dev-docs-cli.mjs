#!/usr/bin/env node
// DEV-DOCS-01 역할 CLI: 각 세션이 자기 기존 Supabase 계정으로 로그인한 세션을 쓴다(별도 토큰 없음).
// 역할은 서버의 프로젝트 멤버 매핑(app.dev_project_members)으로 정해지고, 멤버가 아니면 아무것도 못 한다.
// 할 수 있는 일: 요청 조회(whoami·inbox), 요청 처리 결과 기록(decide: start·done·hold·conflict·reopen), 승인된 색인의 지침 동기화(sync, master·backend),
//   웹에서 고친 지침을 저장소 파일로 내려받기(pull, 관리자이면서 master·backend — DEV-DOCS-GUIDE-EDIT-02).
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
//   node scripts/dev-docs-cli.mjs pull [--dry] [--index docs/dev-management/index.json]
//   node scripts/dev-docs-cli.mjs sync-tasks [--dry] [--workboard <점유판 경로, 없으면 위쪽 폴더에서 찾음>] [--done-limit 300]
// sync-tasks(DEV-TASKS-SYNC-01, master·backend): 점유판 「진행 중」 줄 → 진행 중, 「완료」 줄(위에서부터 --done-limit 줄) → 완료로 작업 표에 맞춘다.
//   작업 번호는 작업 내용(없으면 대상 경로)의 첫 「영문 대문자-숫자」 번호(예 CLIENT-PROGRESS-01). 번호가 없는 줄은 건너뛴다.
//   관리자 화면에서 만든 작업(출처 manual)은 같은 번호라도 바꾸지 않는다(DB 가 판정). --dry 는 로그인 없이 읽은 결과만 보여 준다.
// sync 규칙(DB 가 판정): 파일이 마지막으로 맞춘 판 그대로면 웹 수정을 덮어쓰지 않는다(state web_ahead), 웹과 같으면 대기 해소(in_sync),
//   양쪽이 바뀌면 덮어쓰지 않고 conflict 로 알린다.
// pull: 웹 수정이 파일에 아직 안 간 문서만 받는다. 로컬 파일이 마지막으로 맞춘 판(fileSha256)과 같을 때만 덮어쓰고 바로 sync 로 대기를 푼다.
//   로컬이 다르면(누가 고침·없음) 손대지 않고 keep_local/missing 으로 알린다. 승인된 색인(index.json)에 있는 경로만.
// 쓰기에는 멱등 키(--idem, 없으면 새로 만든다)와 판 번호(--version, 없으면 지금 판을 먼저 읽음)를 보낸다.
// 같은 --idem 으로 다시 보낼 때는 처음과 같은 --version·값을 줘야 처음 결과가 돌아온다(다르면 거절 — 키가 호출자·값에 묶임).
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const CLI_COMMANDS = ["whoami", "inbox", "decide", "sync", "pull", "sync-tasks"];
export const sha256Hex = (s) => createHash("sha256").update(s, "utf8").digest("hex");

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

/** 기존 계정으로 로그인한 Supabase 클라이언트(세션은 이 실행 동안 메모리에만). 다른 스크립트가 가져다 쓸 수 있게 내보낸다 */
export async function client() {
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

export const project = () => process.env.DEV_DOCS_PROJECT || "nadaum";

/** 프로젝트를 붙여 RPC 한 번. 오류는 코드 머리말을 뗀 한글 문구로 던진다 */
export async function rpc(sb, fn, args) {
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

function readIndex(opt) {
  const indexPath = safeRepoPath(opt.index ?? "docs/dev-management/index.json");
  if (!indexPath) throw new Error("색인 경로가 저장소 밖입니다.");
  return JSON.parse(readFileSync(indexPath, "utf8"));
}
const docMeta = (d, ver) => ({ path: d.path, layer: d.layer, title: d.title, program: d.program ?? "", role: d.role ?? "", ownerRole: d.ownerRole ?? "", appliesTo: d.appliesTo ?? "", sourceVersion: ver ?? "" });

async function sync(sb, opt) {
  const index = readIndex(opt);
  const ver = sourceVersion();
  const out = [];
  for (const d of index.docs ?? []) {
    const full = safeRepoPath(d.path);
    const meta = docMeta(d, ver);
    let content = null;
    let error = null;
    try {
      if (!full) throw new Error("저장소 밖 경로");
      content = readFileSync(full, "utf8");
    } catch (e) {
      error = `읽기 실패: ${e.code ?? e.message}`;
    }
    const r = await rpc(sb, "dev_cli_sync_doc", { p_doc: error ? { ...meta, error } : { ...meta, content } });
    out.push({ path: d.path, sha256: r.sha256 ? String(r.sha256).slice(0, 12) : null, changed: r.changed, state: r.state ?? null, error: r.error });
  }
  return out;
}

/**
 * pull 한 문서를 어떻게 할지(순수 함수, 시험용). local = 로컬 파일 원문(없으면 null)
 * - already: 로컬이 이미 DB 원문과 같다 → 쓰지 않고 sync 로 대기만 푼다
 * - write: 로컬이 마지막으로 맞춘 판(fileSha256) 그대로다 → DB 원문으로 덮어쓴다
 * - keep_local: 로컬을 누가 고쳤다 → 보존(웹과 파일을 사람이 맞춰야 함)
 * - missing: 로컬 파일이 없다 → 만들지 않는다
 */
export function planPull(doc, local) {
  if (local === null || local === undefined) return "missing";
  const h = sha256Hex(local);
  if (h === doc.sha256) return "already";
  if (doc.fileSha256 && h === doc.fileSha256) return "write";
  return "keep_local";
}

async function pull(sb, opt) {
  const index = readIndex(opt);
  const approved = new Map((index.docs ?? []).map((d) => [d.path, d]));
  const ver = sourceVersion();
  const { docs } = await rpc(sb, "dev_cli_pull_docs", {});
  const out = [];
  const realRoot = realpathSync(ROOT);
  for (const doc of docs ?? []) {
    const d = approved.get(doc.path);
    const full = d ? safeRepoPath(doc.path) : null;
    if (!d || !full) {
      out.push({ path: doc.path, action: "not_in_index" });
      continue;
    }
    let local = null;
    try {
      const canonical = join(realRoot, doc.path);
      const info = lstatSync(full);
      if (!info.isFile() || info.nlink !== 1 || realpathSync(full) !== canonical) {
        out.push({ path: doc.path, action: "unsafe_path" });
        continue;
      }
      local = readFileSync(full, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const action = planPull(doc, local);
    if (opt.dry || (action !== "write" && action !== "already")) {
      out.push({ path: doc.path, action, dry: Boolean(opt.dry) || undefined });
      continue;
    }
    if (action === "write") writeFileSync(full, doc.content, "utf8");
    const r = await rpc(sb, "dev_cli_sync_doc", { p_doc: { ...docMeta(d, ver), content: doc.content } });
    out.push({ path: doc.path, action, state: r.state ?? null });
  }
  return out;
}

// ─────────────────────────────────────────────
// DEV-TASKS-SYNC-01 점유판 → 작업 표
// ─────────────────────────────────────────────
/** 세션 이름 같은 번호는 작업 번호가 아니다 */
const NOT_TASK_KEYS = new Set(["CC-BACK-01", "CC-ENG-01", "CC-TEST-01", "CX-MASTER-01", "AG-UI-01", "UTF-8"]);
const KEY_RE = /(?<![A-Za-z0-9-])[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+(?![A-Za-z0-9-])/g;

/** 글에서 첫 작업 번호(없으면 null). 숫자가 하나는 있어야 하고 64자까지 */
export function taskKeyOf(text) {
  for (const m of String(text ?? "").matchAll(KEY_RE)) {
    const k = m[0];
    if (!NOT_TASK_KEYS.has(k) && k.length <= 64 && /[0-9]/.test(k)) return k;
  }
  return null;
}

/** 점유판 CLI 칸 → 역할 코드 */
export function roleOf(cli) {
  const c = String(cli ?? "");
  if (/Backend/i.test(c)) return "backend";
  if (/Front/i.test(c)) return "front";
  if (/Tester/i.test(c)) return "tester";
  if (/AGY|Design|Antigravity/i.test(c)) return "design";
  if (/Master|Codex/i.test(c)) return "master";
  return null;
}

/** 표 한 줄 → 칸 배열(앞뒤 | 제거) */
function cells(line) {
  return line.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map((c) => c.trim());
}

/**
 * 점유판 글 → 작업 목록. 「진행 중」(CLI|대상 경로|작업 내용|시작) 은 in_progress, 「완료」(CLI|대상 경로|결과) 는 done.
 * 같은 번호가 여러 줄이면: 진행 중이 완료보다 앞서고, 같은 구역에서는 위(새) 줄이 앞선다. 완료는 위에서부터 doneLimit 줄만 본다.
 */
export function parseWorkboard(text, { doneLimit = 300 } = {}) {
  const lines = String(text).split(/\r?\n/);
  const out = new Map();
  let sec = null;
  let doneSeen = 0;
  const skipped = { noKey: 0 };
  for (const line of lines) {
    if (line.startsWith("## ")) {
      sec = line.startsWith("## 진행 중") ? "in_progress" : line.startsWith("## 완료") ? "done" : null;
      continue;
    }
    if (!sec || !line.trimStart().startsWith("|") || /^\s*\|\s*-/.test(line)) continue;
    const c = cells(line);
    if (c[0] === "CLI") continue;
    if (sec === "done" && ++doneSeen > doneLimit) continue;
    const [cli, target = "", body = ""] = c;
    const key = taskKeyOf(body) ?? taskKeyOf(target);
    if (!key) {
      skipped.noKey++;
      continue;
    }
    if (out.has(key)) continue; // 진행 중 구역이 먼저 나오고, 위 줄이 새 줄
    const title = (body || target).replace(/`/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
    out.set(key, { key, title, role: roleOf(cli), session: String(cli ?? "").replace(/\s+/g, " ").trim().slice(0, 60), status: sec });
  }
  return { tasks: [...out.values()], skipped };
}

/** 저장소 위쪽 폴더를 올라가며 .agents/WORKBOARD.md 를 찾는다(본 저장소·worktree 어디서 돌려도 같은 점유판) */
function findWorkboard() {
  let dir = ROOT;
  for (let i = 0; i < 5; i++) {
    const p = join(dir, ".agents", "WORKBOARD.md");
    if (existsSync(p)) return p;
    dir = dirname(dir);
  }
  throw new Error("점유판(.agents/WORKBOARD.md)을 찾지 못했습니다. --workboard 로 경로를 주세요.");
}

async function syncTasks(sb, opt) {
  const path = opt.workboard ? resolve(ROOT, opt.workboard) : findWorkboard();
  const parsed = parseWorkboard(readFileSync(path, "utf8"), { doneLimit: opt["done-limit"] ? Number(opt["done-limit"]) : 300 });
  const byStatus = (s) => parsed.tasks.filter((t) => t.status === s).length;
  const summary = { file: path, inProgress: byStatus("in_progress"), done: byStatus("done"), skippedNoKey: parsed.skipped.noKey };
  if (opt.dry || !sb) return { ...summary, dry: true, sample: parsed.tasks.slice(0, 5) };
  const total = { created: 0, updated: 0, unchanged: 0, invalid: 0, skippedManual: [], rejected: [] };
  for (let i = 0; i < parsed.tasks.length; i += 200) {
    const r = await rpc(sb, "dev_cli_sync_tasks", { p_tasks: parsed.tasks.slice(i, i + 200) });
    for (const k of ["created", "updated", "unchanged", "invalid"]) total[k] += r[k] ?? 0;
    total.skippedManual.push(...(r.skippedManual ?? []));
    total.rejected.push(...(r.rejected ?? []));
  }
  return { ...summary, ...total };
}

async function main() {
  const { cmd, pos, opt } = parseArgs(process.argv.slice(2));
  if (!CLI_COMMANDS.includes(cmd)) {
    console.log(`명령: ${CLI_COMMANDS.join(" | ")} (자세한 예는 파일 머리 주석)`);
    process.exitCode = cmd ? 2 : 0;
    return;
  }
  // sync-tasks --dry 는 로그인 없이 읽은 결과만
  if (cmd === "sync-tasks" && opt.dry) {
    console.log(JSON.stringify(await syncTasks(null, opt), null, 2));
    return;
  }
  const sb = await client();
  let r;
  if (cmd === "whoami") r = await rpc(sb, "dev_cli_whoami", {});
  else if (cmd === "inbox") r = await rpc(sb, "dev_cli_inbox", {});
  else if (cmd === "sync") r = await sync(sb, opt);
  else if (cmd === "pull") r = await pull(sb, opt);
  else if (cmd === "sync-tasks") r = await syncTasks(sb, opt);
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
