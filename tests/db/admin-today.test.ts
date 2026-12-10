// ADMIN-HOME-TODAY-01·02: 관리자 첫 화면 「오늘 할 일」(20261211003000, 중복 제거 20261211004000)
import { randomUUID } from "node:crypto";
import { beforeAll, expect, it, vi } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

vi.mock("server-only", () => ({}));
const { PUBLIC_INQUIRY_CONSENT_VERSION } = await import("@/features/public-inquiries/contract");
const { clientHashOf, signPublicInquiry } = await import("@/features/public-inquiries/server");

type Item = { kind: string; id: string; companyName: string; title: string; at: string; stage?: string };
type Summary = { counts: { newInquiries: number; overdueContacts: number; staleProjects: number; total: number }; items: Item[] };
let db: Db;
let key: string;
let adminId: string;
let ownerId: string;
let seq = 0;

async function inquiry(name: string) {
  seq += 1;
  const payload = JSON.stringify({
    company_name: name, contact_name: "홍합성", phone: `010-7800-${1000 + seq}`, services: ["로고 제작", "홈페이지 제작"], other_service: "",
    message: "비밀 메시지", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const ch = clientHashOf(key, `198.18.90.${seq}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, ch, at, nonce, signPublicInquiry(key, at, nonce, ch, payload)]));
  return (await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code])).id;
}
const summary = (uid = adminId) => asUser(db, uid, (tx) => one<{ r: Summary }>(tx, "select public.admin_today_summary() as r")).then((x) => x.r);
const followup = (id: string, days: number) =>
  db.query("insert into app.public_inquiry_followups (inquiry_id, next_contact_on, updated_by) values ($1, app.kst_today() + $2::int, $3) on conflict (inquiry_id) do update set next_contact_on = excluded.next_contact_on", [id, days, adminId]);

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "td-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "td-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

it("연락일 오늘·지남(종료 제외) → 신규 → 3일 넘게 멈춘 작업, 개수는 전체, 목록은 10개까지, 기록은 개수만", async () => {
  expect(await summary()).toEqual({ counts: { newInquiries: 0, overdueContacts: 0, staleProjects: 0, total: 0 }, items: [] });

  const due0 = await inquiry("오늘 연락 상회");
  const dueOld = await inquiry("지난 연락 상회");
  const later = await inquiry("내일 연락 상회");
  const closed = await inquiry("종료 상회");
  await followup(due0, 0);
  await followup(dueOld, -2);
  await followup(later, 1);
  await followup(closed, -1);
  await db.query("update public.public_inquiries set status = 'closed' where id = $1", [closed]);
  // 연락일 잡은 상담은 연락함 상태로(신규 개수에서 빠지게)
  await db.query("update public.public_inquiries set status = 'contacted' where id = any($1)", [[due0, dueOld, later]]);
  const fresh = await inquiry("신규 상회");

  const p = await one<{ id: string; title: string }>(db, "select id, title from app.request_projects where inquiry_id = $1 limit 1", [later]);
  await db.query("update app.request_projects set stage_changed_at = now() - interval '3 days 1 minute' where id = $1", [p.id]);
  const pNot = await one<{ id: string }>(db, "select id from app.request_projects where inquiry_id = $1 limit 1", [due0]);
  await db.query("update app.request_projects set stage_changed_at = now() - interval '2 days 23 hours' where id = $1", [pNot.id]);

  const s = await summary();
  expect(s.counts).toEqual({ newInquiries: 1, overdueContacts: 2, staleProjects: 1, total: 4 });
  expect(s.items.map((x) => [x.kind, x.companyName])).toEqual([
    ["overdue", "지난 연락 상회"], ["overdue", "오늘 연락 상회"], ["new", "신규 상회"], ["stale", "내일 연락 상회"],
  ]);
  expect(s.items[0]).toEqual({ kind: "overdue", id: dueOld, companyName: "지난 연락 상회", title: "홈페이지 제작, 로고 제작", at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  expect(s.items[2]!.id).toBe(fresh);
  expect(s.items[3]).toMatchObject({ kind: "stale", id: p.id, title: p.title, stage: expect.any(String) });
  expect(JSON.stringify(s)).not.toMatch(/비밀 메시지|010-7800|홍합성/);

  const log = await one<{ params: Record<string, number>; row_count: number }>(db,
    "select params, row_count from public.admin_access_log where rpc = 'admin_today_summary' and params ->> 'overdue' = '2'");
  expect(log).toEqual({ params: { new: 1, overdue: 2, stale: 1 }, row_count: 4 });

  for (let n = 0; n < 9; n++) await inquiry(`많은 상회 ${n}`);
  const many = await summary();
  expect(many.counts.newInquiries).toBe(10);
  expect(many.items).toHaveLength(10);
  expect(many.items.slice(0, 2).map((x) => x.kind)).toEqual(["overdue", "overdue"]);
  expect(many.items.filter((x) => x.kind === "stale")).toEqual([]); // 10개가 차서 뒤 순위는 잘림(개수에는 있음)
  expect(many.counts.staleProjects).toBe(1);
  expect(many.counts.total).toBe(13);

  // 신규이면서 연락일이 지난 상담: 카드 숫자에는 둘 다, 통합 목록·total 에는 overdue 한 번만
  const both = await inquiry("신규이자 연락 상회");
  await followup(both, -1);
  const d = await summary();
  expect(d.counts).toEqual({ newInquiries: 11, overdueContacts: 3, staleProjects: 1, total: 14 });
  expect(d.items.filter((x) => x.id === both).map((x) => x.kind)).toEqual(["overdue"]);
  expect(d.items).toHaveLength(10);
  expect(new Set(d.items.map((x) => x.id)).size).toBe(10);
});

it("관리자가 아니면 거절, 익명은 실행 권한 없음", async () => {
  await expectDbError(summary(ownerId), /FORBIDDEN|NOT_ADMIN|permission denied/);
  await expectDbError(asUser(db, null, (tx) => tx.query("select public.admin_today_summary()")), /permission denied/);
});
