// ADM-D3 (20261130014000): 공개 상담 동의 문구 판 기록(합성 데이터)
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { CONTACT } from "@/app/_components/nadaum-brand/brand-copy";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let key: string;
let adminId: string;
let ownerId: string;
let seq = 0;
async function submit() {
  const s = ++seq;
  const payload = JSON.stringify({
    company_name: "동의 합성", contact_name: "담당", phone: `010-8600-${String(s).padStart(4, "0")}`, services: ["로고 제작"], other_service: "",
    message: "m", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `198.20.0.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  await asUser(db, null, (tx) => tx.query("select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]));
}
type V = { version: string; known: boolean; inquiryCount: number; retention: string | null; purpose: string | null; items: string | null; refusal: string | null; publishedOn: string | null };
const list = (uid = adminId) => asUser(db, uid, (tx) => one<{ r: V[] }>(tx, "select public.admin_list_consent_versions() as r")).then((x) => x.r);

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "cv2-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "cv2-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("동의 판", () => {
  it("권한: 정의자·익명 불가, 일반 로그인 FORBIDDEN, 표 직접 읽기 불가", async () => {
    const p = await one<{ definer: boolean; anon: boolean; auth: boolean }>(
      db,
      "select p.prosecdef as definer, has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth from pg_proc p where p.oid = to_regprocedure('public.admin_list_consent_versions()')",
    );
    expect(p).toEqual({ definer: true, anon: false, auth: true });
    await expectDbError(list(ownerId), /FORBIDDEN/);
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select * from app.public_inquiry_consent_versions")), /permission denied/);
  });
  it("최신 순 세 판, 판별 동의 건수", async () => {
    await submit();
    await submit();
    const v = await list();
    expect(v.map((x) => [x.version, x.known, x.inquiryCount])).toEqual([
      ["privacy-v3-20261211", true, 2],
      ["privacy-v2-20261124", true, 0],
      ["privacy-v1-20261123", true, 0],
    ]);
    expect(v[2]!.retention).toBe("접수일로부터 1년 보관 후 파기 (관계 법령에 따라 보존이 필요한 경우 해당 기간 보관)");
  });
  it("표에 없는 판 이름으로 들어온 상담도 known=false 로 보인다", async () => {
    await db.query("update public.public_inquiries set consent_version = 'privacy-v0-legacy' where id = (select id from public.public_inquiries limit 1)");
    const v = await list();
    expect(v.find((x) => x.version === "privacy-v0-legacy")).toMatchObject({ known: false, inquiryCount: 1, retention: null });
  });
  it("판 원문은 고치거나 지울 수 없다(관리 역할로도)", async () => {
    await expectDbError(db.query("update app.public_inquiry_consent_versions set retention = 'x'"), /IMMUTABLE_ROW/);
    await expectDbError(db.query("delete from app.public_inquiry_consent_versions"), /IMMUTABLE_ROW/);
    await expectDbError(db.query("truncate app.public_inquiry_consent_versions"), /IMMUTABLE_ROW/);
  });
});

describe("코드 문구와 DB 최신 판이 같다(문구를 바꾸면 새 판 migration 을 더해야 이 시험이 통과한다)", () => {
  it("contract 판 이름 = DB 최신 판, brand-copy 고지 4요소 = DB 원문", async () => {
    const latest = (await list()).filter((x) => x.known)[0]!;
    expect(latest.version).toBe(PUBLIC_INQUIRY_CONSENT_VERSION);
    const desc = (term: string) => CONTACT.privacy.find((p) => p.term === term)?.desc;
    expect(latest.purpose).toBe(desc("수집·이용 목적"));
    expect(latest.items).toBe(desc("수집 항목"));
    expect(latest.retention).toBe(desc("보유·이용 기간"));
    expect(latest.refusal).toBe(desc("동의 거부 권리 및 불이익"));
    expect(CONTACT.privacy.map((p) => p.term)).toEqual(["수집·이용 목적", "수집 항목", "보유·이용 기간", "동의 거부 권리 및 불이익"]);
  });
});

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261130", "ADM-D3-CONSENT-VERSIONS", "rollback_20261130014000.sql");
describe.skipIf(!(() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })())("되돌림", () => {
  it("표·함수만 사라지고 상담은 그대로", async () => {
    const n = (await one<{ n: number }>(db, "select count(*)::int as n from public.public_inquiries")).n;
    await db.exec(readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    expect((await one<{ t: string | null }>(db, "select to_regclass('app.public_inquiry_consent_versions')::text as t")).t).toBeNull();
    expect((await one<{ n: number }>(db, "select count(*)::int as n from public.public_inquiries")).n).toBe(n);
  });
});
