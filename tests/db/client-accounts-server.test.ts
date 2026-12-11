// FLOW-D-IMPL-01: 고객 계정 서버 함수를 실제 DB(PGlite)에 붙여, 토큰 → sha256 → DB 흐름과 결과 변환이 맞는지
import { randomUUID } from "node:crypto";
import { beforeAll, expect, it, vi } from "vitest";
import { asUser, autoClientConsent, createDb, one, seedOwner, type Db } from "./harness";

const st = vi.hoisted(() => ({ db: null as unknown as import("./harness").Db, uid: null as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.18.80.1" }) }));
const client = () => ({
  rpc: async (fn: string, args: Record<string, unknown> = {}) => {
    const keys = Object.keys(args);
    try {
      const r = await asUser(st.db, st.uid, async (tx) => {
        await tx.query("select public.api_pre_request()"); // 운영의 PostgREST 처럼 요청마다 정지 여부를 먼저 본다
        return tx.query<{ r: unknown }>(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, keys.map((k) => args[k]));
      });
      return { data: r.rows[0]?.r ?? null, error: null };
    } catch (e) {
      return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
    }
  },
});
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => client() }));

const ca = await import("@/features/client-accounts/server");
const { PUBLIC_INQUIRY_CONSENT_VERSION } = await import("@/features/public-inquiries/contract");
const { clientHashOf, signPublicInquiry } = await import("@/features/public-inquiries/server");

let db: Db;
let adminId: string;

beforeAll(async () => {
  db = await createDb();
  await autoClientConsent(db);
  st.db = db;
  const key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  process.env.PUBLIC_INQUIRY_SIGNING_KEY = key;
  adminId = (await seedOwner(db, "cs-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
  const payload = JSON.stringify({
    company_name: "계정 서버 상회", contact_name: "오합성", phone: "010-7700-5555", services: ["로고 제작"], other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const ch = clientHashOf(key, "198.18.81.1");
  const at = Date.now();
  const nonce = randomUUID();
  await asUser(db, null, (tx) => tx.query("select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, ch, at, nonce, signPublicInquiry(key, at, nonce, ch, payload)]));
}, 60_000);

it("관리자 초대 → 링크 확인 → 가입·수락 → /my 진행·의견 → 관리자 목록·끊기", async () => {
  const { id: inquiryId, pid } = await one<{ id: string; pid: string }>(db, "select i.id, p.id as pid from public.public_inquiries i join app.request_projects p on p.inquiry_id = i.id where i.company_name = '계정 서버 상회'");
  st.uid = adminId;
  const inv = await ca.adminCreateClientInvite(inquiryId, "  CS-Client@Example.test ");
  if (!inv.ok) throw new Error(inv.message);
  expect(inv.data.joinPath).toMatch(/^\/join\/[A-Za-z0-9_-]{43}$/);
  const token = inv.data.joinPath.slice(ca.CLIENT_JOIN_PATH.length);
  // DB 에는 원문이 없다
  expect((await one<{ n: number }>(db, "select count(*)::int as n from app.client_invites where token_hash = $1", [token])).n).toBe(0);
  expect(await ca.adminCreateClientInvite(inquiryId, "이메일아님")).toMatchObject({ ok: false, code: "VALIDATION", message: "이메일 형식을 확인해 주세요." });

  st.uid = null;
  expect(await ca.checkClientInvite(token)).toEqual({ ok: true, emailMasked: "c***@example.test", companyName: "계정 서버 상회" });
  expect(await ca.checkClientInvite("짧은토큰")).toEqual({ ok: false });

  const { id: me } = await one<{ id: string }>(db, "insert into auth.users (email, email_confirmed_at) values ('cs-client@example.test', now()) returning id");
  st.uid = me;
  expect(await ca.myClientAccount()).toEqual({ client: false, displayName: null, suspended: false });
  expect(await ca.myProgress()).toMatchObject({ ok: false, reason: "not_client" });
  expect(await ca.acceptClientInvite(token)).toMatchObject({ ok: true, inquiryId });
  expect(await ca.acceptClientInvite(token)).toMatchObject({ ok: false, reason: "invalid" });
  expect(await ca.myClientAccount()).toEqual({ client: true, displayName: "오합성", suspended: false });

  st.uid = adminId;
  const item = await asUser(db, adminId, (tx) => one<{ r: { id: string; revision: number } }>(tx, "select public.admin_save_request_project_item($1, null, $2) as r",
    [pid, JSON.stringify({ kind: "deliverable", title: "로고 시안", client_visible: true })])).then((x) => x.r);

  st.uid = me;
  const pr = await ca.myProgress();
  if (!pr.ok) throw new Error(pr.message);
  expect(pr.inquiries).toHaveLength(1);
  expect(pr.inquiries[0]).toMatchObject({ inquiryId, companyName: "계정 서버 상회", projects: [{ id: pid, items: [{ id: item.id, title: "로고 시안" }] }] });
  expect(await ca.myReview(inquiryId, item.id, item.revision, "revise", " 색을 | 바꿔\n주세요 ")).toMatchObject({ ok: true, state: "revise" });
  expect(await ca.myReview(inquiryId, item.id, item.revision, "revise", " ")).toMatchObject({ ok: false, reason: "invalid" });
  expect(await ca.myComment(randomUUID(), pid, null, "남의 상담")).toMatchObject({ ok: false, reason: "not_found" });
  const cm = await ca.myComment(inquiryId, pid, item.id, "댓글");
  if (!cm.ok) throw new Error(cm.message);
  expect(await ca.myDeleteComment(inquiryId, cm.id)).toEqual({ ok: true });
  const fb = await ca.myFeedback();
  if (!fb.ok) throw new Error(fb.message);
  expect(fb.inquiries[0]!.projects[0]!.items[0]).toMatchObject({ id: item.id, state: "revise", reviews: [{ action: "revise", note: "색을 | 바꿔\n주세요" }] });
  expect(await ca.myCaseRequests()).toMatchObject({ ok: true, inquiries: [{ inquiryId, requests: [], consents: [] }] });

  st.uid = adminId;
  const list = await ca.adminListClientAccounts(inquiryId);
  expect(list).toMatchObject({ ok: true, data: { accounts: [{ userId: me, emailMasked: "c***@example.test", unlinkedAt: null }], invites: [{ status: "accepted" }] } });
  expect(await ca.adminUnlinkClientAccount(me, inquiryId)).toEqual({ ok: true, data: null });
  expect(await ca.adminUnlinkClientAccount(me, inquiryId)).toMatchObject({ ok: false, code: "NOT_FOUND" });
  st.uid = me;
  expect(await ca.myProgress()).toEqual({ ok: true, inquiries: [] });

  st.uid = (await seedOwner(db, "cs-owner@example.test")).userId;
  expect(await ca.adminListClientAccounts(inquiryId)).toMatchObject({ ok: false, code: "NOT_FOUND" });
});

it("QA-FLOWD-MY-01 D1: 정지된 고객은 오류가 아니라 정지로 나오고 자료는 보이지 않는다. 풀면 다시 보인다", async () => {
  const { user_id } = await one<{ user_id: string }>(db, "select user_id from app.client_accounts limit 1");
  await db.query("insert into app.account_suspensions (user_id, suspended_by) values ($1, $2)", [user_id, adminId]);
  st.uid = user_id;
  expect(await ca.myClientAccount()).toEqual({ client: false, displayName: null, suspended: true });
  expect(await ca.myProgress()).toMatchObject({ ok: false, reason: "suspended" });
  await db.query("delete from app.account_suspensions where user_id = $1", [user_id]);
  expect(await ca.myClientAccount()).toMatchObject({ client: true, suspended: false });
});
