// ADM-A5 일부 (20261130002000): 공개 상담 검색·기간(합성 데이터)
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let key: string;
let adminId: string;
let ownerId: string;
const ids: Record<string, string> = {};
const refs: Record<string, string> = {};

let seq = 0;
async function submit(name: string, company: string, contact: string, phone: string, createdAtKst: string) {
  const s = ++seq;
  const payload = JSON.stringify({
    company_name: company, contact_name: contact, phone, services: ["로고 제작"], other_service: "",
    message: "검색 합성 요청", reference_url: "", desired_timeline: "", budget_range: "",
    privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `192.0.2.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) =>
    one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]),
  );
  const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code]);
  // 접수 번호의 날짜·무작위 값이 숫자 검색어와 겹치지 않게 고정한다(261230에는 123이 들어 있다)
  const ref = `ND-000000-${name.toUpperCase().repeat(6).slice(0, 6)}`;
  // 접수 시각을 한국 시각 기준으로 옮겨 둔다(기간 경계 시험)
  await db.query("update public.public_inquiries set ref_code = $3, created_at = ($2::timestamp at time zone 'Asia/Seoul') where id = $1", [id, createdAtKst, ref]);
  ids[name] = id;
  refs[name] = ref;
}

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "as-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성 관리자')", [adminId]);
  ownerId = (await seedOwner(db, "as-owner@example.test")).userId;
  await submit("a", "검색꽃집", "김합성", "010-5100-1234", "2026-11-01 00:00:00");
  await submit("b", "100% 상회", "이합성", "010-5200-5678", "2026-11-15 23:59:59");
  await submit("c", "a_b 공방", "박꽃집", "02-5300-9012", "2026-11-16 00:00:00");
  await submit("d", "가나다", "최합성", "010-5400-1234", "2025-12-31 12:00:00");
}, 60_000);

type Row = { id: string };
const search = (args: unknown[]) =>
  asUser(db, adminId, (tx) => tx.query<Row>("select id from public.admin_search_public_inquiries($1, $2, $3, $4, $5, $6, $7)", args)).then((r) => r.rows.map((x) => x.id));
const nameOf = (list: string[]) => list.map((id) => Object.keys(ids).find((k) => ids[k] === id) ?? "?");
const q = (text: string | null, from: string | null = null, to: string | null = null, status: string | null = null) => search([text, from, to, status, 50, null, null]).then(nameOf);
const lastLog = () => one<{ rpc: string; params: Record<string, unknown>; row_count: number }>(db, "select rpc, params, row_count from public.admin_access_log order by seq desc limit 1");

describe("권한", () => {
  it("정의자·search_path 고정, 익명 실행 불가, 일반 로그인은 FORBIDDEN", async () => {
    const p = await one<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean }>(
      db,
      `select p.prosecdef as definer, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
         from pg_proc p where p.oid = to_regprocedure('public.admin_search_public_inquiries(text, date, date, text, integer, timestamptz, uuid)')`,
    );
    expect(p).toEqual({ definer: true, cfg: ['search_path=""'], anon: false, auth: true });
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select * from public.admin_search_public_inquiries('꽃')")), /FORBIDDEN/);
    await expectDbError(asUser(db, null, (tx) => tx.query("select * from public.admin_search_public_inquiries('꽃')")), /permission denied/);
  });
});

describe("검색어", () => {
  it("업체명·담당자 모두에서, 최신 순", async () => {
    expect(await q("꽃집")).toEqual(["c", "a"]);
    expect(await q("합성")).toEqual(["b", "a", "d"]);
  });
  it("접수 번호로", async () => {
    expect(await q(refs.b!)).toEqual(["b"]);
  });
  it("숫자가 4개 이상이면 전화번호 숫자(하이픈 무시)에서도", async () => {
    expect(await q("1234")).toEqual(["a", "d"]);
    expect(await q("010-5200")).toEqual(["b"]);
    expect(await q("123")).toEqual([]);
  });
  it("%·_·\\ 는 글자 그대로", async () => {
    expect(await q("%")).toEqual(["b"]);
    expect(await q("a_b")).toEqual(["c"]);
    expect(await q("_")).toEqual(["c"]);
    expect(await q("\\")).toEqual([]);
  });
  it("기록에는 검색어 글자 수만", async () => {
    await q("김합성");
    const log = await lastLog();
    expect(log).toMatchObject({ rpc: "admin_search_public_inquiries", row_count: 1, params: { q_length: 3, from: null, to: null } });
    expect(JSON.stringify(log)).not.toContain("김합성");
  });
});

describe("기간(한국 날짜, 끝일 포함)", () => {
  it("경계: 11-15 23:59:59 는 15일, 11-16 00:00 은 16일", async () => {
    expect(await q(null, "2026-11-01", "2026-11-15")).toEqual(["b", "a"]);
    expect(await q(null, "2026-11-16", "2026-11-16")).toEqual(["c"]);
    expect(await q(null, null, "2026-10-31")).toEqual(["d"]);
    expect(await q(null, "2026-11-02")).toEqual(["c", "b"]);
  });
  it("검색어·기간·상태를 함께", async () => {
    await asUser(db, adminId, (tx) => tx.query("select * from public.admin_set_public_inquiry_status($1, 'closed', 'new')", [ids.a]));
    expect(await q("합성", "2026-11-01", "2026-11-30")).toEqual(["b", "a"]);
    expect(await q("합성", "2026-11-01", "2026-11-30", "closed")).toEqual(["a"]);
  });
  it("쪽 넘김 커서", async () => {
    const first = await asUser(db, adminId, (tx) =>
      tx.query<{ id: string; created_at: string }>("select id, created_at::text from public.admin_search_public_inquiries('합성', null, null, null, 1)"),
    );
    expect(nameOf(first.rows.map((r) => r.id))).toEqual(["b"]);
    expect(await search(["합성", null, null, null, 5, first.rows[0]!.created_at, first.rows[0]!.id]).then(nameOf)).toEqual(["a", "d"]);
  });
});

describe("거절", () => {
  it("빈 조건·51자·뒤집힌 기간·366일 초과·모르는 상태", async () => {
    await expectDbError(q("   "), /검색어나 기간을 하나 이상/);
    await expectDbError(q("가".repeat(51)), /50자 이하/);
    await q("가".repeat(50));
    await expectDbError(q(null, "2026-11-02", "2026-11-01"), /시작일이 끝일보다/);
    await expectDbError(q(null, "2025-01-01", "2026-01-02"), /최대 366일/);
    await q(null, "2025-01-01", "2026-01-01");
    await expectDbError(q("꽃", null, null, "done"), /알 수 없는 상담 상태/);
  });
});

describe("CSV 내보내기용 조회(주인님 결정 2026-11-30)", () => {
  const exp = (from: string | null, to: string | null, text: string | null = null, status: string | null = null) =>
    asUser(db, adminId, (tx) => tx.query<{ ref_code: string; phone: string }>("select * from public.admin_export_public_inquiries($1, $2, $3, $4)", [from, to, text, status])).then((r) =>
      r.rows.map((x) => x.ref_code),
    );
  it("정의자·익명 불가, 일반 로그인은 FORBIDDEN", async () => {
    const p = await one<{ definer: boolean; anon: boolean; auth: boolean }>(
      db,
      `select p.prosecdef as definer, has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
         from pg_proc p where p.oid = to_regprocedure('public.admin_export_public_inquiries(date, date, text, text)')`,
    );
    expect(p).toEqual({ definer: true, anon: false, auth: true });
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select * from public.admin_export_public_inquiries('2026-11-01', '2026-11-30')")), /FORBIDDEN/);
  });
  it("기간 안 전부를 오래된 순으로, 검색어·상태는 찾기와 같다", async () => {
    expect(await exp("2026-11-01", "2026-11-30")).toEqual([refs.a, refs.b, refs.c]);
    expect(await exp("2026-11-01", "2026-11-30", "합성")).toEqual([refs.a, refs.b]);
    expect(await exp("2026-11-01", "2026-11-15", null, "closed")).toEqual([refs.a]);
  });
  it("내보낸 사실을 별도 동작 이름으로 기록(검색어 대신 글자 수, 건수)", async () => {
    await exp("2026-11-01", "2026-11-30", "김합성");
    const log = await lastLog();
    expect(log).toEqual({
      rpc: "admin_export_public_inquiries",
      params: { action: "public_inquiry_export", q_length: 3, from: "2026-11-01", to: "2026-11-30", status: null },
      row_count: 1,
    });
    expect(JSON.stringify(log)).not.toContain("김합성");
  });
  it("기간 필수·뒤집힘·366일 초과는 거절", async () => {
    await expectDbError(exp(null, "2026-11-30"), /접수 기간/);
    await expectDbError(exp("2026-11-30", null), /접수 기간/);
    await expectDbError(exp("2026-11-30", "2026-11-01"), /시작일이 끝일보다/);
    await expectDbError(exp("2025-01-01", "2026-01-02"), /최대 366일/);
  });
  // 5천 건 넣기: CLIENT-PROGRESS-01 접수 트리거가 건마다 신청 프로젝트도 만들어 여러 시험을 함께 돌릴 때 5초를 넘길 수 있다 → 20초
  it("5000건이 넘으면 거절하고 기록하지 않는다", async () => {
    const before = (await one<{ n: number }>(db, "select count(*)::int as n from public.admin_access_log where rpc = 'admin_export_public_inquiries'")).n;
    await db.query(
      `insert into public.public_inquiries (ref_code, company_name, contact_name, phone, phone_digits, services, message, privacy_consent_at, consent_version, client_hash, created_at)
       select 'ND-251001-' || upper(lpad(to_hex(g), 6, '0')), '대량', '대량', '010', '01000000000', array['logo'], 'm', now(), 'v', repeat('a', 64),
              ('2025-10-01 12:00'::timestamp at time zone 'Asia/Seoul')
         from generate_series(1, 5001) g`,
    );
    await expectDbError(exp("2025-10-01", "2025-10-01"), /5000건까지.*5001건/);
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.admin_access_log where rpc = 'admin_export_public_inquiries'")).n).toBe(before);
    await db.query("delete from public.public_inquiries where company_name = '대량'");
  }, 20_000);
});
