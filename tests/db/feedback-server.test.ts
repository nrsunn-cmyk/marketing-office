// FLOW-C-IMPL-01: 고객 의견 서버 함수를 실제 DB(PGlite)에 붙여, 앱 서명(본문 sha256 포함)이 DB 와 맞는지·결과 변환이 맞는지
import { randomUUID } from "node:crypto";
import { beforeAll, expect, it, vi } from "vitest";
import { asUser, createDb, one, seedOwner, type Db } from "./harness";

const st = vi.hoisted(() => ({ db: null as unknown as import("./harness").Db, uid: null as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.18.60.1" }) }));
const client = () => ({
  rpc: async (fn: string, args: Record<string, unknown>) => {
    const keys = Object.keys(args);
    try {
      const r = await asUser(st.db, st.uid, (tx) =>
        tx.query<{ r: unknown }>(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, keys.map((k) => args[k])),
      );
      return { data: r.rows[0]?.r ?? null, error: null };
    } catch (e) {
      return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
    }
  },
});
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => client() }));

const fb = await import("@/features/client-progress/feedback");
const { PUBLIC_INQUIRY_CONSENT_VERSION } = await import("@/features/public-inquiries/contract");
const { clientHashOf, signPublicInquiry } = await import("@/features/public-inquiries/server");

let db: Db;
let key: string;
let adminId: string;

beforeAll(async () => {
  db = await createDb();
  st.db = db;
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  process.env.PUBLIC_INQUIRY_SIGNING_KEY = key;
  adminId = (await seedOwner(db, "fs-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

it("고객이 서버 함수로 확인·수정 요청·댓글 → 관리자 의견함·확인·답글 → 고객 화면에 반영", async () => {
  const payload = JSON.stringify({
    company_name: "의견 서버 상회", contact_name: "윤합성", phone: "010-7500-4321", services: ["로고 제작"], other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const ch = clientHashOf(key, "198.18.61.1");
  const at = Date.now();
  const nonce = randomUUID();
  const { ref_code: ref } = await asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, ch, at, nonce, signPublicInquiry(key, at, nonce, ch, payload)]));
  const { pid } = await one<{ pid: string }>(db, "select p.id as pid from app.request_projects p join public.public_inquiries i on i.id = p.inquiry_id where i.ref_code = $1", [ref]);
  const it1 = await asUser(db, adminId, (tx) => one<{ r: { id: string; revision: number } }>(tx, "select public.admin_save_request_project_item($1, null, $2) as r",
    [pid, JSON.stringify({ kind: "deliverable", title: "로고 시안", client_visible: true })])).then((x) => x.r);

  st.uid = null;
  const seen = await fb.feedbackFromRequest(ref, "4321");
  if (!seen.ok) throw new Error(seen.message);
  expect(seen.projects[0]!.items[0]).toMatchObject({ id: it1.id, revision: it1.revision, reviewable: true, state: "none", reviews: [] });

  const ok1 = await fb.reviewItemFromRequest(ref, "4321", it1.id, it1.revision, "approve", null);
  expect(ok1).toMatchObject({ ok: true, state: "approved" });
  // 구분 기호·줄바꿈·앞뒤 공백이 있어도 서명이 맞는다(앱과 DB 가 같은 글을 본다)
  const rv = await fb.reviewItemFromRequest(ref, "4321", it1.id, it1.revision, "revise", "  색을 | 바꿔\n주세요  ");
  expect(rv).toMatchObject({ ok: true, state: "revise" });
  expect(await fb.reviewItemFromRequest(ref, "4321", it1.id, it1.revision, "revise", "  ")).toMatchObject({ ok: false, reason: "invalid" });
  expect(await fb.reviewItemFromRequest(ref, "4321", it1.id, it1.revision + 1, "approve", null)).toMatchObject({ ok: false, reason: "stale" });
  expect(await fb.reviewItemFromRequest(ref, "0000", it1.id, it1.revision, "approve", null)).toMatchObject({ ok: false, reason: "not_found" });
  const cm = await fb.commentFromRequest(ref, "4321", pid, it1.id, "  댓글 | 하나\n둘 ");
  expect(cm.ok).toBe(true);
  const cm2 = await fb.commentFromRequest(ref, "4321", pid, null, "전체 의견");
  if (!cm2.ok) throw new Error(cm2.message);
  expect(await fb.deleteCommentFromRequest(ref, "4321", cm2.id)).toEqual({ ok: true });

  st.uid = adminId;
  const inbox = await fb.adminFeedbackInbox(200);
  if (!inbox.ok) throw new Error(inbox.message);
  const mine = inbox.data.items.filter((x) => x.projectId === pid);
  expect(mine.map((x) => [x.kind, x.action, x.body])).toEqual([["review", "revise", "색을 | 바꿔\n주세요"], ["comment", null, "댓글 | 하나\n둘"]]);
  expect(await fb.adminAckFeedback(mine.filter((x) => x.kind === "review").map((x) => x.id), mine.filter((x) => x.kind === "comment").map((x) => x.id))).toEqual({ ok: true, data: 2 });
  const reply = await fb.adminReplyFeedback(pid, it1.id, "다음 시안에 반영하겠습니다");
  expect(reply.ok).toBe(true);
  expect(await fb.adminReplyFeedback(pid, null, " ")).toMatchObject({ ok: false, code: "VALIDATION" });
  const pf = await fb.adminProjectFeedback(pid);
  if (!pf.ok) throw new Error(pf.message);
  expect(pf.data.allApproved).toBe(false);
  expect(pf.data.items[0]!.state).toBe("revise");

  st.uid = null;
  const after = await fb.feedbackFromRequest(ref, "4321");
  if (!after.ok) throw new Error(after.message);
  const p = after.projects[0]!;
  expect(p.items[0]!.reviews.map((r) => [r.action, r.cancelled, r.acked, r.canCancel])).toEqual([["revise", false, true, false], ["approve", true, false, false]]);
  expect(p.comments.map((c) => [c.author, c.deleted, c.body, c.acked])).toEqual([
    ["client", false, "댓글 | 하나\n둘", true], ["client", true, null, false], ["admin", false, "다음 시안에 반영하겠습니다", true],
  ]);
  expect(await fb.cancelReviewFromRequest(ref, "4321", p.items[0]!.reviews[0]!.id)).toMatchObject({ ok: false, reason: "acked" });
});

it("관리자가 아니면 NOT_FOUND, 서명 키가 없으면 고객 함수는 unavailable, 잘못된 id 는 invalid", async () => {
  st.uid = (await seedOwner(db, "fs-owner@example.test")).userId;
  expect(await fb.adminFeedbackInbox()).toMatchObject({ ok: false, code: "NOT_FOUND" });
  st.uid = null;
  expect(await fb.reviewItemFromRequest("ND-261210-ABCDEF", "1234", "nope", 1, "approve", null)).toMatchObject({ ok: false, reason: "invalid" });
  expect(await fb.commentFromRequest("ND-261210-ABCDEF", "1234", randomUUID(), null, "x".repeat(1001))).toMatchObject({ ok: false, reason: "invalid" });
  const saved = process.env.PUBLIC_INQUIRY_SIGNING_KEY;
  process.env.PUBLIC_INQUIRY_SIGNING_KEY = "";
  expect(await fb.feedbackFromRequest("ND-261210-ABCDEF", "1234")).toMatchObject({ ok: false, reason: "unavailable" });
  process.env.PUBLIC_INQUIRY_SIGNING_KEY = saved;
});
