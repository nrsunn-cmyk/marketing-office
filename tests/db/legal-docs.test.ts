// LEGAL-ADMIN-01: 약관·개인정보 문안 초안과 게시(20261211018000)
import { beforeAll, expect, it } from "vitest";
import { parseLegalBody } from "@/features/legal/parse";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let adminId: string;
let staffId: string;
const rpc = <T>(uid: string | null, sql: string, params: unknown[] = []) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const save = (kind: string, body: string | null, rev: number, uid: string | null = adminId) => rpc<number>(uid, "public.admin_save_legal_draft($1, '제목', $2, $3)", [kind, body, rev]);
const publish = (kind: string, rev: number, at: string | null = null, uid: string | null = adminId) => rpc<string>(uid, "public.admin_publish_legal_doc($1, $2, $3)", [kind, rev, at]);
const pub = (kind: string) => rpc<{ version: string; body: string } | null>(null, "public.public_legal_doc($1)", [kind]);
const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "ld-admin@example.test")).userId;
  staffId = (await seedOwner(db, "ld-staff@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

it("처음에는 초안 3개만 있고 아무것도 공개되지 않는다. 빈칸이 있으면 게시할 수 없다", async () => {
  const docs = await rpc<{ kind: string; body: string; revision: number; versions: unknown[] }[]>(adminId, "public.admin_legal_docs()");
  expect(docs.map((d) => [d.kind, d.revision, d.versions.length])).toEqual([["policy", 1, 0], ["privacy", 1, 0], ["terms", 1, 0]]);
  for (const d of docs) await expectDbError(publish(d.kind, 1), /VALIDATION: 【】/);
  expect(await pub("terms")).toBeNull();
  expect(await pub("policy")).toBeNull();
  expect(await rpc(null, "public.public_client_consent_texts()")).toEqual({ ok: false });
  // 실제 초안이 화면용 조항으로 나뉜다
  const clauses = (kind: string) => parseLegalBody(docs.find((d) => d.kind === kind)!.body);
  expect(clauses("terms").filter((c) => /^제\d+조/.test(c.title))).toHaveLength(13);
  expect(clauses("policy").filter((c) => c.title)).toHaveLength(8);
  expect(clauses("policy").flatMap((c) => c.blocks).filter((b) => b.type === "table")).toHaveLength(2);
});

it("관리자만. 표는 직접 못 읽는다", async () => {
  for (const uid of [null, staffId]) {
    const deny = uid ? /FORBIDDEN/ : /permission denied/;
    await expectDbError(rpc(uid, "public.admin_legal_docs()"), deny);
    await expectDbError(save("terms", "x", 1, uid), deny);
    await expectDbError(publish("terms", 1, null, uid), deny);
  }
  await expectDbError(asUser(db, adminId, (tx) => tx.query("select * from app.legal_drafts")), /permission denied/);
});

it("저장과 게시가 나뉘고, 게시본은 초안을 고쳐도 그대로다", async () => {
  expect(await save("policy", " 첫 글 ", 1)).toBe(2);
  expect(await pub("policy")).toBeNull();
  await expectDbError(save("policy", "낡은 화면", 1), /CONFLICT/);
  await expectDbError(publish("policy", 1), /CONFLICT/);
  for (const bad of ["", " ", null, "가".repeat(20001)]) await expectDbError(save("policy", bad, 2), /VALIDATION/);
  await expectDbError(save("none", "x", 1), /NOT_FOUND/);

  const v1 = await publish("policy", 2);
  expect(v1).toMatch(/^policy-\d{8}-1$/);
  expect(await pub("policy")).toMatchObject({ version: v1, title: "제목", body: "첫 글" });
  await expectDbError(publish("policy", 2), /VALIDATION: 이미 게시한/);
  await save("policy", "둘째 글", 2);
  expect(await pub("policy")).toMatchObject({ version: v1, body: "첫 글" });

  // 앞날로 게시하면 그날까지 지금 판이 보인다
  await expectDbError(publish("policy", 3, later(400)), /VALIDATION: 시행일은 1년/);
  expect(await publish("policy", 3, later(7))).toMatch(/-2$/);
  expect(await pub("policy")).toMatchObject({ version: v1 });
  await save("policy", "셋째 글", 3);
  await expectDbError(publish("policy", 4), /VALIDATION: 시행일을 먼저/);
  await expectDbError(db.query("update app.client_consent_versions set body = 'x'"), /IMMUTABLE_ROW/);
  expect((await one<{ n: number }>(db, "select count(*)::int as n from public.admin_access_log where rpc in ('admin_save_legal_draft', 'admin_publish_legal_doc')")).n).toBe(5);
});

it("약관과 가입 동의를 둘 다 게시해야 가입이 열리고, 가입 동의 문구와 모르는 이름은 공개 화면에 나오지 않는다", async () => {
  await save("terms", "약관", 1);
  await publish("terms", 2, "2020-01-01T00:00:00Z"); // 지난 시각이면 지금부터
  expect(await rpc(null, "public.public_client_consent_texts()")).toEqual({ ok: false });
  await save("privacy", "동의", 1);
  await publish("privacy", 2);
  expect(await rpc(null, "public.public_client_consent_texts()")).toMatchObject({ ok: true, terms: { body: "약관" }, privacy: { body: "동의" } });
  expect(await pub("terms")).toMatchObject({ body: "약관" });
  for (const k of ["privacy", "x", null]) expect(await pub(k as string)).toBeNull();
});
