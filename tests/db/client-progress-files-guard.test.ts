// QA-REGRESS-D1-01(Tester): P5 고객 파일 받기 보안 회귀 보강(Tester 결함 D1, 20261201007000 수정분).
// client-progress-files.test.ts 의 H5·H2·H6 재발 방지 시험에 빠진 경우만 더한다(합성 데이터, storage.objects 흉내).
//  - 받기 허가 순간 「일반 로그인 사용자」도 목록 0
//  - client-progress 저장소 정책이 anon 뿐 아니라 public 역할에도 열려 있지 않음(public 정책은 익명에게도 적용된다)
//  - 익명·일반 로그인은 올라간 파일을 지우거나 고치지 못함
import { createHmac, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createDb, one, seedOwner, type Db } from "./harness";

type J = Record<string, unknown>;
let db: Db;
let key: string;
let adminId: string;
let ownerId: string;
let seq = 0;

async function submit() {
  const s = ++seq;
  const payload = JSON.stringify({
    company_name: "보안 합성 상회", contact_name: "최합성", phone: `010-6200-${String(3000 + s)}`, services: ["홈페이지 제작"], other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `198.18.3.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]));
  const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code]);
  const { pid } = await one<{ pid: string }>(db, "select id as pid from app.request_projects where inquiry_id = $1 order by sort_order limit 1", [id]);
  return { ref: r.ref_code, last4: String(3000 + s), projectId: pid };
}
const admin = <T = J>(sql: string, params: unknown[] = []) => asUser(db, adminId, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const newItem = (projectId: string) =>
  admin<{ id: string; revision: number }>("public.admin_save_request_project_item($1, null, $2, null)", [projectId, { kind: "deliverable", title: "결과물", client_visible: true }]);
const visibleObjects = (uid: string | null) =>
  asUser(db, uid, (tx) => tx.query<{ name: string }>("select name from storage.objects where bucket_id = 'client-progress' order by name")).then((r) => r.rows.map((x) => x.name));

async function attach(itemId: string) {
  const b = await admin<{ upload_id: string; storage_key: string }>("public.admin_begin_project_item_upload($1, $2, $3, $4)", [itemId, "결과.png", "image/png", 1234]);
  await asUser(db, adminId, (tx) => tx.query("insert into storage.objects (bucket_id, name, metadata) values ('client-progress', $1, $2)", [b.storage_key, { size: 1234, mimetype: "image/png" }]));
  const rev = (await one<{ revision: number }>(db, "select revision from app.request_project_items where id = $1", [itemId])).revision;
  await admin("public.admin_finish_project_item_upload($1, $2, $3)", [b.upload_id, null, rev]);
  return b.storage_key;
}
function grant(ref: string, last4: string, itemId: string) {
  const client = clientHashOf(key, "203.0.113.150");
  const at = Date.now();
  const nonce = randomUUID();
  const sig = createHmac("sha256", key).update(`public_progress_file|${at}|${nonce}|${client}|${ref}|${last4}|${itemId}`, "utf8").digest("hex");
  return asUser(db, null, (tx) => one<{ r: J }>(tx, "select public.public_progress_file_grant($1, $2, $3, $4, $5, $6, $7) as r", [ref, last4, itemId, client, at, nonce, sig])).then((x) => x.r);
}

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "guard-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "guard-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("고객 파일 받기 보안 보강(Tester D1)", () => {
  it("고객이 받는 순간, 관리자가 아닌 일반 로그인 사용자도 저장소 목록 0", async () => {
    const q = await submit();
    const it1 = await newItem(q.projectId);
    const k = await attach(it1.id);
    expect((await grant(q.ref, q.last4, it1.id)).ok).toBe(true);
    expect(await visibleObjects(ownerId)).not.toContain(k);
    expect(await visibleObjects(null)).toEqual([]);
    expect(await visibleObjects(adminId)).toContain(k);
  });

  it("client-progress 저장소 정책은 anon·public 역할에 열려 있지 않다(public 정책은 익명에게도 적용)", async () => {
    const rows = (
      await db.query<{ policyname: string; roles: string[] }>(
        "select policyname, roles::text[] as roles from pg_policies where schemaname = 'storage' and tablename = 'objects' and (policyname like 'client_progress%' or coalesce(qual, '') like '%client-progress%' or coalesce(with_check, '') like '%client-progress%')",
      )
    ).rows;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.roles, r.policyname).not.toContain("anon");
      expect(r.roles, r.policyname).not.toContain("public");
    }
  });

  it("익명·일반 로그인은 올라간 파일을 지우거나 고치지 못한다", async () => {
    const q = await submit();
    const k = await attach((await newItem(q.projectId)).id);
    for (const uid of [null, ownerId]) {
      const del = await asUser(db, uid, (tx) => tx.query("delete from storage.objects where bucket_id = 'client-progress' and name = $1", [k]).then((r) => r.affectedRows ?? 0).catch(() => 0));
      const upd = await asUser(db, uid, (tx) => tx.query("update storage.objects set metadata = $2 where bucket_id = 'client-progress' and name = $1", [k, { size: 1, mimetype: "text/plain" }]).then((r) => r.affectedRows ?? 0).catch(() => 0));
      expect([del, upd], String(uid)).toEqual([0, 0]);
    }
    const left = await one<{ size: string }>(db, "select metadata->>'size' as size from storage.objects where bucket_id = 'client-progress' and name = $1", [k]);
    expect(left.size).toBe("1234");
  });
});
