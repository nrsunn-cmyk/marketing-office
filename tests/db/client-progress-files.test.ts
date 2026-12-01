// CLIENT-PROGRESS-01 P5 (20261201005000): 자료함 파일 올리기·받기(합성 데이터, 저장소는 storage.objects 흉내)
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

type J = Record<string, unknown>;
let db: Db;
let key: string;
let adminId: string;
let ownerId: string;
let seq = 0;

async function submit(services = ["홈페이지 제작"]) {
  const s = ++seq;
  const payload = JSON.stringify({
    company_name: "파일 합성 상회", contact_name: "박합성", phone: `010-6100-${String(2000 + s)}`, services, other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `198.18.2.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]));
  const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code]);
  const { pid } = await one<{ pid: string }>(db, "select id as pid from app.request_projects where inquiry_id = $1 order by sort_order limit 1", [id]);
  return { id, ref: r.ref_code, last4: String(2000 + s), projectId: pid };
}
const admin = <T = J>(sql: string, params: unknown[] = [], uid = adminId) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const newItem = (projectId: string, visible = true, kind = "deliverable") =>
  admin<{ id: string; revision: number }>("public.admin_save_request_project_item($1, null, $2, null)", [projectId, { kind, title: "결과물", client_visible: visible }]);
const begin = (itemId: string, name = "시안.png", mime = "image/png", size = 1234) =>
  admin<{ upload_id: string; storage_key: string }>("public.admin_begin_project_item_upload($1, $2, $3, $4)", [itemId, name, mime, size]);
/** 브라우저가 서명 링크로 올린 것처럼: 관리자 로그인 역할로 storage.objects 에 넣는다(정책 검사를 받는다) */
const putObject = (name: string, size: number, mime: string, uid: string | null = adminId) =>
  asUser(db, uid, (tx) => tx.query("insert into storage.objects (bucket_id, name, metadata) values ('client-progress', $1, $2)", [name, { size, mimetype: mime }]));
const finish = (uploadId: string, revision: number, sha: string | null = null) =>
  admin<{ id: string; revision: number }>("public.admin_finish_project_item_upload($1, $2, $3)", [uploadId, sha, revision]);
const visibleObjects = (uid: string | null) =>
  asUser(db, uid, (tx) => tx.query<{ name: string }>("select name from storage.objects where bucket_id = 'client-progress' order by name")).then((r) => r.rows.map((x) => x.name));

function grant(ref: string, last4: string, itemId: string, ip = "203.0.113.120") {
  const client = clientHashOf(key, ip);
  const at = Date.now();
  const nonce = randomUUID();
  const sig = createHmac("sha256", key).update(`public_progress_file|${at}|${nonce}|${client}|${ref}|${last4}|${itemId}`, "utf8").digest("hex");
  return asUser(db, null, (tx) => one<{ r: J }>(tx, "select public.public_progress_file_grant($1, $2, $3, $4, $5, $6, $7) as r", [ref, last4, itemId, client, at, nonce, sig])).then((x) => x.r);
}

/** 예약 → 올리기 → 확정까지 한 번에 */
async function attach(itemId: string, name = "시안.png", mime = "image/png", size = 1234) {
  const b = await begin(itemId, name, mime, size);
  await putObject(b.storage_key, size, mime);
  const rev = (await one<{ revision: number }>(db, "select revision from app.request_project_items where id = $1", [itemId])).revision;
  await finish(b.upload_id, rev);
  return b.storage_key;
}

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "cf-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "cf-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("버킷·권한", () => {
  it("비공개 버킷 50MB, SVG·HTML 같은 실행 형식은 받지 않는다", async () => {
    const b = await one<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(db, "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'client-progress'");
    expect([b.public, Number(b.file_size_limit)]).toEqual([false, 52428800]);
    for (const bad of ["image/svg+xml", "text/html", "application/javascript", "application/x-msdownload"]) expect(b.allowed_mime_types).not.toContain(bad);
  });
  it("새 표 2개: RLS 켜짐, 익명·로그인 직접 접근 불가(받기 허가 표는 007000 보안 수정으로 없앰)", async () => {
    for (const t of ["request_project_uploads", "request_project_file_trash"]) {
      const r = await one<J>(db, `select c.relrowsecurity as rls, has_table_privilege('anon', c.oid, 'SELECT') as a, has_table_privilege('authenticated', c.oid, 'SELECT') as u from pg_class c where c.oid = ('app.' || $1)::regclass`, [t]);
      expect([t, r]).toEqual([t, { rls: true, a: false, u: false }]);
    }
  });
  it("관리자 RPC 는 일반 로그인 FORBIDDEN·익명 권한 없음", async () => {
    const q = await submit();
    const it1 = await newItem(q.projectId);
    await expectDbError(admin("public.admin_begin_project_item_upload($1, 'a.png', 'image/png', 10)", [it1.id], ownerId), /FORBIDDEN/);
    await expectDbError(asUser(db, null, (tx) => tx.query("select public.admin_list_progress_file_trash()")), /permission denied/);
  });
});

describe("관리자 올리기", () => {
  it("형식·크기·이름 검사", async () => {
    const q = await submit();
    const it1 = await newItem(q.projectId);
    await expectDbError(begin(it1.id, "a.svg", "image/svg+xml"), /VALIDATION: mime/);
    await expectDbError(begin(it1.id, "a.png", "image/png", 52428801), /VALIDATION: size/);
    await expectDbError(begin(it1.id, "../a.png", "image/png"), /VALIDATION: file_name/);
    // 형식 ↔ 확장자 짝(Tester 경미 지적)
    for (const [name, mime] of [["x.exe", "text/plain"], ["x.html", "text/plain"], ["a.png", "image/jpeg"], ["확장자없음", "image/png"], ["a.svg.png", "application/pdf"]]) {
      await expectDbError(begin(it1.id, name, mime), /확장자가 형식과 맞지 않습니다/);
    }
    expect((await begin(it1.id, "사진.JPEG", "image/jpeg")).storage_key).toMatch(/\.jpeg$/);
    const b = await begin(it1.id, "최종 시안.PNG");
    expect(b.storage_key).toMatch(new RegExp(`^${q.projectId}/${it1.id}/[0-9a-f-]{36}\\.png$`));
  });
  it("저장소 넣기 정책: 예약한 경로만, 관리자 본인만", async () => {
    const q = await submit();
    const it1 = await newItem(q.projectId);
    const b = await begin(it1.id);
    await expectDbError(putObject(`${q.projectId}/${it1.id}/임의.png`, 10, "image/png"), /row-level security/);
    await expectDbError(putObject(b.storage_key, 1234, "image/png", ownerId), /row-level security/);
    await expectDbError(putObject(b.storage_key, 1234, "image/png", null), /row-level security/);
    await putObject(b.storage_key, 1234, "image/png");
  });
  it("확정: 파일이 없거나 크기·형식이 다르면 거절, 맞으면 붙이고 링크는 지운다", async () => {
    const q = await submit();
    const it1 = await admin<{ id: string; revision: number }>("public.admin_save_request_project_item($1, null, $2, null)", [q.projectId, { kind: "image", title: "로고", link_url: "https://example.test/a.png" }]);
    const b = await begin(it1.id);
    await expectDbError(finish(b.upload_id, it1.revision), /저장소에 올린 파일이 없습니다/);
    await putObject(b.storage_key, 999, "image/png");
    await expectDbError(finish(b.upload_id, it1.revision), /크기·형식이 예약과 다릅니다/);
    await db.query("update storage.objects set metadata = $2 where name = $1", [b.storage_key, { size: 1234, mimetype: "image/png" }]);
    await expectDbError(finish(b.upload_id, it1.revision + 5), /CONFLICT/);
    const r = await finish(b.upload_id, it1.revision, "a".repeat(64));
    expect(r.revision).toBe(it1.revision + 1);
    const row = await one<J>(db, "select file_key, file_name, file_mime, file_bytes::int as file_bytes, link_url from app.request_project_items where id = $1", [it1.id]);
    expect(row).toEqual({ file_key: b.storage_key, file_name: "시안.png", file_mime: "image/png", file_bytes: 1234, link_url: null });
    await expectDbError(finish(b.upload_id, r.revision), /이미 끝난 올리기/);
  });
  it("파일을 바꾸면 옛 파일은 지울 파일로, 떼기도 지울 파일로", async () => {
    const q = await submit();
    const it1 = await newItem(q.projectId);
    const k1 = await attach(it1.id);
    const k2 = await attach(it1.id, "새.pdf", "application/pdf", 50);
    const trash = async () => (await admin<string[]>("public.admin_list_progress_file_trash(500)")).filter((x) => x === k1 || x === k2);
    expect(await trash()).toEqual([k1]);
    const rev = (await one<{ revision: number }>(db, "select revision from app.request_project_items where id = $1", [it1.id])).revision;
    await admin("public.admin_remove_project_item_file($1, $2)", [it1.id, rev]);
    expect((await trash()).sort()).toEqual([k1, k2].sort());
  });
  it("관리자는 저장소 파일을 볼 수 있고, 일반 로그인·익명은 못 본다", async () => {
    const q = await submit();
    const k = await attach((await newItem(q.projectId)).id);
    expect(await visibleObjects(adminId)).toContain(k);
    expect(await visibleObjects(ownerId)).not.toContain(k);
    expect(await visibleObjects(null)).not.toContain(k);
  });
});

describe("고객 받기", () => {
  it("맞으면 확인 결과(경로·이름)만 서버에 돌려주고, 익명은 그 뒤에도 저장소를 전혀 못 본다(Tester 결함 H5 재발 방지)", async () => {
    const q = await submit();
    const pub = await newItem(q.projectId, true);
    const priv = await newItem(q.projectId, false);
    const kPub = await attach(pub.id);
    await attach(priv.id);
    expect(await grant(q.ref, q.last4, pub.id)).toEqual({ ok: true, storage_key: kPub, file_name: "시안.png" });
    // 고객이 받는 순간에 남이 익명으로 목록을 조회해도 0개
    expect(await visibleObjects(null)).toEqual([]);
    const pol = await one<{ n: number }>(db, "select count(*)::int as n from pg_policies where tablename = 'objects' and policyname like 'client_progress%' and 'anon' = any (roles)");
    expect(pol.n).toBe(0);
    expect(await one<{ t: string | null }>(db, "select to_regclass('app.progress_file_grants')::text as t")).toEqual({ t: null });
  });
  it("비공개·숨긴 자료, 다른 신청의 자료는 NOT_FOUND", async () => {
    const q = await submit();
    const other = await submit();
    const priv = await newItem(q.projectId, false);
    await attach(priv.id);
    const otherItem = await newItem(other.projectId, true);
    await attach(otherItem.id);
    const hidden = await newItem(q.projectId, true);
    await attach(hidden.id);
    const hrev = (await one<{ revision: number }>(db, "select revision from app.request_project_items where id = $1", [hidden.id])).revision;
    await admin("public.admin_hide_request_project_record('item', $1, $2)", [hidden.id, hrev]);
    expect(await grant(q.ref, q.last4, priv.id)).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await grant(q.ref, q.last4, otherItem.id)).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await grant(q.ref, q.last4, hidden.id)).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await visibleObjects(null)).toEqual([]);
  });
  it("전화 뒤 4자리가 틀리면 실패로 세고, 같은 접속자 5번이면 맞아도 잠금(조회와 같은 판정·기록)", async () => {
    const q = await submit();
    const it1 = await newItem(q.projectId, true);
    await attach(it1.id);
    for (let i = 0; i < 5; i++) expect(await grant(q.ref, "0000", it1.id, "203.0.113.130")).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await grant(q.ref, q.last4, it1.id, "203.0.113.130")).toEqual({ ok: false, error: "RATE_LIMITED" });
    expect(await grant(q.ref, q.last4, it1.id, "203.0.113.140")).toMatchObject({ ok: true });
  });
  it("서명이 틀리면 거절", async () => {
    const q = await submit();
    const it1 = await newItem(q.projectId, true);
    const client = clientHashOf(key, "203.0.113.150");
    await expectDbError(
      asUser(db, null, (tx) => tx.query("select public.public_progress_file_grant($1, $2, $3, $4, $5, $6, $7)", [q.ref, q.last4, it1.id, client, Date.now(), randomUUID(), "0".repeat(64)])),
      /BAD_SIGNATURE/,
    );
  });
});

describe("파기", () => {
  it("상담을 지우면 붙은 파일·확정 안 된 예약 경로가 지울 파일로 들어가고, 저장소에서 지운 것만 확인된다", async () => {
    const q = await submit();
    const it1 = await newItem(q.projectId);
    const k = await attach(it1.id);
    const pending = await begin(it1.id, "남은.png");
    await db.query("delete from public.public_inquiries where id = $1", [q.id]);
    const trash = await admin<string[]>("public.admin_list_progress_file_trash(500)");
    expect(trash).toEqual(expect.arrayContaining([k, pending.storage_key]));
    // 아직 저장소에 남아 있으면 확인되지 않는다
    expect(await admin<number>("public.admin_confirm_progress_file_trash($1)", [[k]])).toBe(0);
    await asUser(db, adminId, (tx) => tx.query("delete from storage.objects where bucket_id = 'client-progress' and name = $1", [k]));
    expect(await admin<number>("public.admin_confirm_progress_file_trash($1)", [[k, pending.storage_key]])).toBe(2);
    expect((await admin<string[]>("public.admin_list_progress_file_trash(500)")).filter((x) => x === k || x === pending.storage_key)).toEqual([]);
  });
  it("관리자만 저장소 파일을 지울 수 있다", async () => {
    const q = await submit();
    const k = await attach((await newItem(q.projectId)).id);
    await asUser(db, ownerId, (tx) => tx.query("delete from storage.objects where name = $1", [k]));
    expect((await db.query("select 1 from storage.objects where name = $1", [k])).rows.length).toBe(1);
  });
});

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261201", "CLIENT-PROGRESS", "rollback_20261201005000.sql");
const hasRollback = (() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })();
// 되돌림 SQL 은 이 PC 의 Plan 폴더에만 있다(CI 에는 없어 건너뜀)
describe.skipIf(!hasRollback)("되돌림", () => {
  it("007000 되돌림: 형식·확장자 검사 함수가 사라지고 005000 모양(허가 표·익명 정책)으로 돌아온다", async () => {
    await db.exec(readFileSync(ROLLBACK.replace("rollback_20261201005000", "rollback_20261201007000"), "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    const r = await one<J>(db, `select to_regprocedure('app.client_progress_ext_ok(text, text)')::text as e, to_regclass('app.progress_file_grants')::text as g,
      (select count(*)::int from pg_policies where tablename = 'objects' and policyname = 'client_progress_objects_grant_select') as p`);
    expect(r).toEqual({ e: null, g: "app.progress_file_grants", p: 1 });
  });
  it("파일 기능만 사라지고 고객 조회·관리자 자료함(P1)은 그대로", async () => {
    await db.exec("delete from storage.objects where bucket_id = 'client-progress'");
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    const r = await one<J>(db, `select to_regclass('app.request_project_uploads')::text as t, to_regprocedure('public.public_progress_file_grant(text, text, uuid, text, bigint, uuid, text)')::text as f,
      (select count(*)::int from storage.buckets where id = 'client-progress') as b, (select count(*)::int from pg_policies where tablename = 'objects' and policyname like 'client_progress%') as p`);
    expect(r).toEqual({ t: null, f: null, b: 0, p: 0 });
    const q = await submit();
    const it1 = await newItem(q.projectId);
    expect(it1.id).toMatch(/^[0-9a-f-]{36}$/);
    await db.query("delete from public.public_inquiries where id = $1", [q.id]);
  });
});
