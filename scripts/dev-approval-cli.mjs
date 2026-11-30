#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "./dev-docs-cli.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TASK_KEY = /^[A-Z0-9][A-Z0-9-]{1,63}$/;
const REQUEST_KEY = /^REQ-\d{6}$/;
const PRIVATE_FILE = /(^|\/)(\.env[^/]*|[^/]*(secret|credential|private[_-]?key)[^/]*|[^/]*\.(pem|pfx|p12|key))$/i;
const SAFE_PATH = /^(?!\/|[A-Za-z]:)(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\\x00-\x1f\x7f]{1,350}$/;

export function changedFiles(output) {
  if (!output) return [];
  const tokens = output.split("\0");
  if (tokens.pop() !== "" || tokens.length % 2 !== 0) throw new Error("Git 변경 목록 형식을 읽을 수 없습니다.");
  const files = [];
  for (let i = 0; i < tokens.length; i += 2) {
    const [status, path] = [tokens[i], tokens[i + 1]];
    if (!/^[AMDT]$/.test(status) || !SAFE_PATH.test(path)) throw new Error("연결할 수 없는 파일 경로나 변경 종류가 있습니다.");
    if (!PRIVATE_FILE.test(path)) files.push({ status, path });
  }
  if (files.length > 200) throw new Error("한 커밋에 연결할 수 있는 파일은 최대 200개입니다.");
  return files;
}

function git(...args) {
  return execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
}

function commitChanges(ref) {
  const commit = git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();
  const [, firstParent] = git("rev-list", "--parents", "-1", commit).trim().split(" ");
  const raw = firstParent
    ? git("diff", "--name-status", "--no-renames", "-z", firstParent, commit, "--")
    : git("diff-tree", "--root", "--no-commit-id", "--name-status", "--no-renames", "-r", "-z", commit, "--");
  return { commit, files: changedFiles(raw) };
}

function getTaskKey(value) {
  if (!TASK_KEY.test(value ?? "")) throw new Error("작업 ID는 영문 대문자·숫자·-로 2~64자입니다.");
  return value;
}

function positiveInteger(value, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > max) throw new Error(`1~${max} 범위의 정수를 입력해 주세요.`);
  return number;
}

async function waitForApproval(call, task, seconds) {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const inbox = await call("dev_cli_inbox", {});
    const decisions = (inbox.approvalDecisions ?? []).filter(({ taskKey }) => taskKey === task);
    if (decisions.length) return decisions;
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("아직 승인 결과가 없습니다. inbox 또는 wait로 다시 확인할 수 있습니다.");
    await delay(Math.min(remaining, 3000));
  }
}

function usage() {
  console.log([
    "request <작업 ID> --title <제목> --scope <승인 범위> [--body <내용>] [--idem <UUID>]",
    "inbox",
    "wait <작업 ID> [--seconds 300]",
    "ack <요청 ID> --version <판 번호>",
    "start <작업 ID>",
    "submit <작업 ID> [--commit HEAD]",
    "record-files <작업 ID> [--commit HEAD]",
  ].join("\n"));
}

async function main() {
  const { cmd, pos, opt } = parseArgs(process.argv.slice(2));
  if (!["request", "inbox", "wait", "ack", "start", "submit", "record-files"].includes(cmd)) {
    usage();
    process.exitCode = cmd ? 2 : 0;
    return;
  }
  const { client, rpc } = await import("./dev-docs-cli.mjs");
  const sb = await client();
  const call = (name, args) => rpc(sb, name, args);
  try {
    let result;
    switch (cmd) {
      case "request":
        if (!opt.title || opt.title === "true" || !opt.scope || opt.scope === "true") throw new Error("제목과 승인 범위를 적어 주세요.");
        result = await call("dev_cli_request_approval", {
          p_key: getTaskKey(pos[0]), p_title: opt.title, p_scope: opt.scope,
          p_body: opt.body ?? null, p_idem: opt.idem ?? randomUUID(),
        });
        break;
      case "inbox":
        result = (await call("dev_cli_inbox", {})).approvalDecisions ?? [];
        break;
      case "wait":
        result = await waitForApproval(call, getTaskKey(pos[0]), positiveInteger(opt.seconds ?? 300, 3600));
        break;
      case "ack":
        if (!REQUEST_KEY.test(pos[0] ?? "")) throw new Error("승인 결과에서 받은 요청 ID를 입력해 주세요.");
        result = await call("dev_cli_ack_approval", { p_key: pos[0], p_version: positiveInteger(opt.version, 2147483647) });
        break;
      case "start":
        result = await call("dev_cli_update_task", { p_key: getTaskKey(pos[0]), p_action: "start", p_commit: null });
        break;
      case "submit":
      case "record-files": {
        const key = getTaskKey(pos[0]);
        const { commit, files } = commitChanges(opt.commit ?? "HEAD");
        if (!files.length) throw new Error("커밋에서 연결할 파일을 찾지 못했습니다.");
        result = await call("dev_cli_record_task_files", { p_key: key, p_commit: commit, p_files: files });
        if (cmd === "submit") {
          result = await call("dev_cli_update_task", { p_key: key, p_action: "submit", p_commit: commit });
        }
        break;
      }
    }
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await sb.auth.signOut({ scope: "local" });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
