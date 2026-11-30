// PUBLIC-INQUIRY-R2-E4-01 (배포 번호 20261130012100, 원래 20261128001000): 접속자 구분값(client_hash)을 접수 2일 뒤 '0'×64 로 바꾼다(합성 데이터)
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createDb, expectDbError, one, type Db } from "./harness";

const ZERO = "0".repeat(64);
let db: Db;
let key: string;
beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
}, 60_000);

let seq = 0;
/** 서버와 같은 방식으로 서명해 익명 접수 1건 */
async function submit(ip: string) {
  seq++;
  const payload = JSON.stringify({
    company_name: "구분값 합성 상회", contact_name: "구분검사", phone: `010-8300-${String(seq).padStart(4, "0")}`, services: ["로고 제작"], other_service: "",
    message: "합성 요청 내용", reference_url: "", desired_timeline: "", budget_range: "",
    privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, ip);
  const at = Date.now();
  const nonce = randomUUID();
  return asUser(db, null, (tx) =>
    one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]),
  );
}
/** 접수 시각을 과거로 둔 행을 직접 넣는다(관리자 경로 아님, 시험 준비용) */
async function seedOld(daysAgo: string, hash: string) {
  seq++;
  const id = randomUUID();
  await db.query(
    `insert into public.public_inquiries (id, ref_code, company_name, contact_name, phone, phone_digits, services, message,
       privacy_consent_at, consent_version, client_hash, created_at, updated_at)
     values ($1, $4, '옛 합성', '옛검사', '010-8400-0000', '01084000000',
       array['logo'], '합성', now(), 'v', $2, now() - $3::interval, now() - $3::interval)`,
    [id, hash, daysAgo, `ND-261101-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`],
  );
  return id;
}
const row = (id: string) => one<{ h: string; u: string }>(db, "select client_hash as h, updated_at::text as u from public.public_inquiries where id = $1", [id]);
const hex = (n: number) => n.toString(16).padStart(64, "a");

describe("client_hash 2일 뒤 정리", () => {
  it("함수 속성: 일수 2, 둘 다 search_path 고정·PUBLIC/익명/로그인 실행 불가, 트리거는 문장 단위 AFTER INSERT 1개", async () => {
    expect((await one<{ d: number }>(db, "select app.public_inquiry_client_hash_days() as d")).d).toBe(2);
    for (const fn of ["app.public_inquiry_client_hash_days()", "app.public_inquiry_expire_client_hash()"]) {
      const p = await one<{ cfg: string[]; pub: boolean; anon: boolean; auth: boolean }>(
        db,
        `select p.proconfig as cfg,
                exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as pub,
                has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth
           from pg_proc p where p.oid = '${fn}'::regprocedure`,
      );
      expect(p).toEqual({ cfg: ['search_path=""'], pub: false, anon: false, auth: false });
    }
    const t = await db.query<{ tgname: string; tgtype: number }>(
      "select tgname, tgtype from pg_trigger where tgrelid = 'public.public_inquiries'::regclass and not tgisinternal and tgname = 'public_inquiries_expire_client_hash'",
    );
    // tgtype 4 = INSERT, 행 단위(1)·BEFORE(2) 비트 없음. 같은 표의 다른 트리거(1차 묶음 접수 막기·ADM-A3 알림)는 따로 있다(통합 4cdab3f)
    expect(t.rows).toEqual([{ tgname: "public_inquiries_expire_client_hash", tgtype: 4 }]);
  });

  it("접수가 들어오면 2일 지난 행만 0×64, 2일 안 된 행·새 행은 그대로, updated_at 은 안 바뀜", async () => {
    const old3 = await seedOld("3 days", hex(1));
    const old49h = await seedOld("49 hours", hex(2));
    const young = await seedOld("47 hours", hex(3));
    const before = await row(old3);
    const r = await submit("198.51.100.10");
    expect((await row(old3)).h).toBe(ZERO);
    expect((await row(old49h)).h).toBe(ZERO);
    expect((await row(young)).h).toBe(hex(3));
    expect((await row(old3)).u).toBe(before.u);
    const fresh = await one<{ h: string }>(db, "select client_hash as h from public.public_inquiries where ref_code = $1", [r.ref_code]);
    expect(fresh.h).toBe(clientHashOf(key, "198.51.100.10"));
  });

  it("제출 제한은 그대로: 같은 접속자 10분 3건 뒤 RATE_LIMITED, 0×64 행은 다른 접속자 제한에 섞이지 않음", async () => {
    for (let i = 0; i < 5; i++) await seedOld("5 days", ZERO);
    await submit("198.51.100.20");
    await submit("198.51.100.20");
    await submit("198.51.100.20");
    await expectDbError(submit("198.51.100.20"), /RATE_LIMITED/);
    await expect(submit("198.51.100.21")).resolves.toMatchObject({ ref_code: expect.stringMatching(/^ND-/) });
  });

  it("되돌림 SQL 뒤 트리거·함수 0개, 접수는 계속 된다", async () => {
    const sql = readFileSync("C:/nadaum/Plan/Claude-Backend-20261128/PUBLIC-INQUIRY-R2-E4-01/rollback_20261128001000.sql", "utf8");
    await db.exec(sql);
    const n = await one<{ f: number; t: number }>(
      db,
      `select (select count(*)::int from pg_proc where proname in ('public_inquiry_client_hash_days', 'public_inquiry_expire_client_hash')) as f,
              (select count(*)::int from pg_trigger where tgname = 'public_inquiries_expire_client_hash') as t`,
    );
    expect(n).toEqual({ f: 0, t: 0 });
    const old = await seedOld("4 days", hex(9));
    await submit("198.51.100.30");
    expect((await row(old)).h).toBe(hex(9));
  });
});
