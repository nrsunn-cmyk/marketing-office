// FLOW-C-IMPL-01 (20261211001000): 결과물별 승인·수정 요청·댓글, 관리자 확인, 의견 알림(합성 데이터, 실제 발송 없음)
import { createHash, createHmac, randomUUID } from "node:crypto";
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
let ipSeq = 0;

type J = Record<string, unknown>;
const admin = <T = J>(sql: string, params: unknown[] = [], uid = adminId) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const anon = <T = J>(sql: string, params: unknown[] = []) => asUser(db, null, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const sign = (msg: string) => createHmac("sha256", key).update(msg, "utf8").digest("hex");
const textHash = (s: string | null) => (s === null ? "" : createHash("sha256").update(s, "utf8").digest("hex"));

/** 공개 상담 1건 → 프로젝트 id·접수번호·전화 끝 4자리 */
async function inquiry() {
  const s = ++ipSeq;
  const payload = JSON.stringify({
    company_name: "의견 합성 상회", contact_name: "최합성", phone: `010-7400-${String(s).padStart(4, "0")}`, services: ["홈페이지 제작"], other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `198.18.50.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const { ref_code } = await asUser(db, null, (tx) =>
    one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]),
  );
  const { pid, iid } = await one<{ pid: string; iid: string }>(db,
    "select p.id as pid, i.id as iid from app.request_projects p join public.public_inquiries i on i.id = p.inquiry_id where i.ref_code = $1 limit 1", [ref_code]);
  return { ref: ref_code, last4: String(s).padStart(4, "0"), pid, iid };
}

/** 관리자 자료 저장(고객 공개 결과물 기본) → id·판 */
async function item(pid: string, over: J = {}, id: string | null = null, rev: number | null = null) {
  const r = await admin<J>("public.admin_save_request_project_item($1, $2, $3, $4)", [pid, id, JSON.stringify({ kind: "deliverable", title: "시안 1차", client_visible: true, ...over }), rev]);
  return { id: String(r.id), revision: Number(r.revision) };
}

let clientSeq = 0;
const newClient = () => clientHashOf(key, `198.18.51.${++clientSeq}`);
type Who = { ref: string; last4: string };

/** 고객 RPC 서명 호출(앱 서버와 같은 메시지 형식) */
async function call(kind: "read" | "review" | "review_cancel" | "comment" | "comment_delete", who: Who, a: J = {}, opt: { client?: string; badExtra?: string; nonce?: string } = {}) {
  const client = opt.client ?? newClient();
  const at = Date.now();
  const nonce = opt.nonce ?? randomUUID();
  const base = `public_feedback_${kind}|${at}|${nonce}|${client}|${who.ref}|${who.last4}`;
  const head = [who.ref, who.last4, client, at, nonce];
  if (kind === "read") return anon<J>("public.public_progress_feedback($1, $2, $3, $4, $5, $6)", [...head, sign(base)]);
  if (kind === "review") {
    const note = (a.note ?? null) as string | null;
    const extra = opt.badExtra ?? `|${a.itemId}|${a.revision}|${a.action}|${textHash(note)}`;
    return anon<J>("public.public_progress_review($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)", [...head, sign(base + extra), a.itemId, a.revision, a.action, note]);
  }
  if (kind === "review_cancel") return anon<J>("public.public_progress_review_cancel($1, $2, $3, $4, $5, $6, $7)", [...head, sign(`${base}|${a.reviewId}`), a.reviewId]);
  if (kind === "comment") {
    const body = (a.body ?? null) as string | null;
    const extra = opt.badExtra ?? `|${a.projectId}|${a.itemId ?? "-"}|${textHash(body)}`;
    return anon<J>("public.public_progress_comment($1, $2, $3, $4, $5, $6, $7, $8, $9)", [...head, sign(base + extra), a.projectId, a.itemId ?? null, body]);
  }
  return anon<J>("public.public_progress_comment_delete($1, $2, $3, $4, $5, $6, $7)", [...head, sign(`${base}|${a.commentId}`), a.commentId]);
}
const projectOf = (r: J, pid: string) => (r.projects as J[]).find((p) => p.id === pid)!;
const itemOf = (r: J, pid: string, iid: string) => (projectOf(r, pid).items as J[]).find((i) => i.id === iid)!;
/** 트리거를 잠시 끄고(시험 준비용) 만든 시각을 옮긴다 */
const ageComment = (id: string, minutes: number) =>
  db.exec(`set session_replication_role = replica; update app.request_feedback_comments set created_at = now() - interval '${minutes} minutes' where id = '${id}'; set session_replication_role = origin;`);

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "cf-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "cf-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("권한", () => {
  it("표 3개는 익명·로그인 모두 직접 읽기·쓰기 불가", async () => {
    for (const t of ["request_item_reviews", "request_feedback_comments", "request_feedback_log"]) {
      for (const uid of [null, ownerId]) {
        await expectDbError(asUser(db, uid, (tx) => tx.query(`select 1 from app.${t}`)), /permission denied/);
      }
    }
  });

  it("고객 RPC 는 정의자·익명 실행, 관리자 RPC 는 익명 불가, 도우미는 직접 호출 불가", async () => {
    const props = (sig: string) => one<{ definer: boolean; cfg: string[]; anon: boolean; auth: boolean }>(db,
      `select p.prosecdef as definer, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth
         from pg_proc p where p.oid = $1::regprocedure`, [sig]);
    for (const sig of [
      "public.public_progress_feedback(text, text, text, bigint, uuid, text)",
      "public.public_progress_review(text, text, text, bigint, uuid, text, uuid, integer, text, text)",
      "public.public_progress_review_cancel(text, text, text, bigint, uuid, text, uuid)",
      "public.public_progress_comment(text, text, text, bigint, uuid, text, uuid, uuid, text)",
      "public.public_progress_comment_delete(text, text, text, bigint, uuid, text, uuid)",
      "public.notify_claim(text[], integer, bigint, uuid, text)",
    ]) expect([sig, await props(sig)]).toEqual([sig, { definer: true, cfg: ['search_path=""'], anon: true, auth: true }]);
    for (const sig of [
      "public.admin_list_feedback_inbox(integer)", "public.admin_get_project_feedback(uuid)", "public.admin_ack_feedback(uuid[], uuid[])",
      "public.admin_reply_feedback(uuid, uuid, text)", "public.admin_hide_feedback_comment(uuid)",
    ]) expect([sig, await props(sig)]).toEqual([sig, { definer: true, cfg: ['search_path=""'], anon: false, auth: true }]);
    const helpers = await db.query<{ n: string }>(
      `select p.proname as n from pg_proc p where p.pronamespace = 'app'::regnamespace
          and p.proname in ('feedback_notify', 'feedback_notify_one', 'feedback_limit', 'feedback_write_ok', 'feedback_text_hash', 'feedback_reviewable', 'item_review_state', 'client_feedback_json')
          and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    expect(helpers.rows).toEqual([]);
  });

  it("관리자 RPC 는 관리자가 아니면 FORBIDDEN", async () => {
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select public.admin_list_feedback_inbox(10)")), /FORBIDDEN/);
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select public.admin_ack_feedback('{}', '{}')")), /FORBIDDEN/);
  });
});

describe("승인·수정 요청", () => {
  it("승인 → 지금 판 승인, 관리자가 자료를 고치면 「다시 확인 필요」, 예전 판으로 보내면 STALE", async () => {
    const q = await inquiry();
    const it1 = await item(q.pid);
    const r = await call("review", q, { itemId: it1.id, revision: it1.revision, action: "approve" });
    expect(r).toMatchObject({ ok: true, state: "approved" });
    expect(itemOf(await call("read", q), q.pid, it1.id)).toMatchObject({ reviewable: true, state: "approved", revision: it1.revision });
    const it2 = await item(q.pid, { title: "시안 1차(수정)" }, it1.id, it1.revision);
    expect(it2.revision).toBe(it1.revision + 1);
    expect(itemOf(await call("read", q), q.pid, it1.id)).toMatchObject({ state: "stale" });
    expect(await call("review", q, { itemId: it1.id, revision: it1.revision, action: "approve" })).toEqual({ ok: false, error: "STALE" });
    expect(await call("review", q, { itemId: it1.id, revision: it2.revision, action: "approve" })).toMatchObject({ ok: true, state: "approved" });
  });

  it("수정 요청은 내용이 있어야 하고(INVALID), 새 기록이 확인 전 기록을 대신한다", async () => {
    const q = await inquiry();
    const it1 = await item(q.pid);
    expect(await call("review", q, { itemId: it1.id, revision: it1.revision, action: "revise", note: "   " })).toEqual({ ok: false, error: "INVALID" });
    expect(await call("review", q, { itemId: it1.id, revision: it1.revision, action: "revise", note: "x".repeat(1001) })).toEqual({ ok: false, error: "INVALID" });
    expect(await call("review", q, { itemId: it1.id, revision: it1.revision, action: "delete" })).toEqual({ ok: false, error: "INVALID" });
    const a = await call("review", q, { itemId: it1.id, revision: it1.revision, action: "approve" });
    const b = await call("review", q, { itemId: it1.id, revision: it1.revision, action: "revise", note: "  로고를 더 크게 | 줄바꿈\n포함  " });
    expect(b).toMatchObject({ ok: true, state: "revise" });
    const reviews = itemOf(await call("read", q), q.pid, it1.id).reviews as J[];
    expect(reviews.map((x) => [x.id, x.action, x.cancelled, x.can_cancel])).toEqual([[b.id, "revise", false, true], [a.id, "approve", true, false]]);
    expect(reviews[0]!.note).toBe("로고를 더 크게 | 줄바꿈\n포함");
  });

  it("남의 자료·숨긴 자료·비공개 자료·필요 문서는 모두 NOT_FOUND, 틀린 4자리도 NOT_FOUND", async () => {
    const q = await inquiry();
    const other = await inquiry();
    const mine = await item(q.pid);
    const theirs = await item(other.pid);
    const priv = await item(q.pid, { client_visible: false });
    const doc = await item(q.pid, { kind: "required_doc", doc_status: "requested" });
    const hidden = await item(q.pid);
    await admin("public.admin_hide_request_project_record('item', $1, $2)", [hidden.id, hidden.revision]);
    for (const t of [theirs, priv, doc, { id: hidden.id, revision: hidden.revision + 1 }, { id: randomUUID(), revision: 1 }]) {
      expect(await call("review", q, { itemId: t.id, revision: t.revision, action: "approve" })).toEqual({ ok: false, error: "NOT_FOUND" });
    }
    expect(await call("review", { ref: q.ref, last4: "9999" }, { itemId: mine.id, revision: mine.revision, action: "approve" })).toEqual({ ok: false, error: "NOT_FOUND" });
    // 고객 읽기에는 비공개·숨긴 자료가 나오지 않고 필요 문서는 승인 대상이 아니다
    const ids = (projectOf(await call("read", q), q.pid).items as J[]).map((x) => [x.id, x.reviewable, x.state]);
    expect(ids).toEqual([[mine.id, true, "none"], [doc.id, false, null]]);
  });

  it("서명: 내용을 바꿔치기하면 BAD_SIGNATURE, 같은 nonce 두 번 거절", async () => {
    const q = await inquiry();
    const it1 = await item(q.pid);
    await expectDbError(call("review", q, { itemId: it1.id, revision: it1.revision, action: "revise", note: "진짜" }, { badExtra: `|${it1.id}|${it1.revision}|revise|${textHash("가짜")}` }), /BAD_SIGNATURE/);
    const client = newClient();
    const nonce = randomUUID();
    await call("read", q, {}, { client, nonce });
    await expectDbError(call("read", q, {}, { client, nonce }), /BAD_SIGNATURE/);
  });

  it("취소: 확인 전에는 되고(다른 접속자도 같은 상담이면), 확인 뒤에는 ACKED, 남의 기록은 NOT_FOUND", async () => {
    const q = await inquiry();
    const other = await inquiry();
    const it1 = await item(q.pid);
    const a = await call("review", q, { itemId: it1.id, revision: it1.revision, action: "approve" });
    expect(await call("review_cancel", other, { reviewId: a.id })).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await call("review_cancel", q, { reviewId: a.id })).toEqual({ ok: true });
    expect(await call("review_cancel", q, { reviewId: a.id })).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(itemOf(await call("read", q), q.pid, it1.id)).toMatchObject({ state: "none" });
    const b = await call("review", q, { itemId: it1.id, revision: it1.revision, action: "approve" });
    expect(await admin<number>("public.admin_ack_feedback($1, $2)", [[b.id], []])).toBe(1);
    expect(await call("review_cancel", q, { reviewId: b.id })).toEqual({ ok: false, error: "ACKED" });
    // 확인한 기록은 새 기록이 와도 취소 표시되지 않는다
    await call("review", q, { itemId: it1.id, revision: it1.revision, action: "revise", note: "다시 봐 주세요" });
    const rows = await db.query<{ id: string; cancelled_at: string | null }>("select id, cancelled_at from app.request_item_reviews where id = $1", [b.id]);
    expect(rows.rows[0]!.cancelled_at).toBeNull();
  });

  it("중단된 프로젝트는 LOCKED", async () => {
    const q = await inquiry();
    const it1 = await item(q.pid);
    await db.query("update app.request_projects set stage = 'stopped' where id = $1", [q.pid]);
    expect(await call("review", q, { itemId: it1.id, revision: it1.revision, action: "approve" })).toEqual({ ok: false, error: "LOCKED" });
    expect(await call("comment", q, { projectId: q.pid, body: "안녕하세요" })).toEqual({ ok: false, error: "LOCKED" });
  });
});

describe("댓글", () => {
  it("프로젝트·자료 댓글, 10분 안 삭제, 10분 뒤 EXPIRED, 확인 뒤 ACKED, 지운 글 본문은 내지 않는다", async () => {
    const q = await inquiry();
    const it1 = await item(q.pid);
    expect(await call("comment", q, { projectId: q.pid, body: "" })).toEqual({ ok: false, error: "INVALID" });
    expect(await call("comment", q, { projectId: q.pid, itemId: randomUUID(), body: "없는 자료" })).toEqual({ ok: false, error: "NOT_FOUND" });
    const c1 = await call("comment", q, { projectId: q.pid, body: "전체 의견" });
    const c2 = await call("comment", q, { projectId: q.pid, itemId: it1.id, body: "<b>자료</b> 의견" });
    const c3 = await call("comment", q, { projectId: q.pid, body: "오래된 의견" });
    expect([c1.ok, c2.ok, c3.ok]).toEqual([true, true, true]);
    await expectDbError(call("comment", q, { projectId: q.pid, body: "진짜" }, { badExtra: `|${q.pid}|-|${textHash("가짜")}` }), /BAD_SIGNATURE/);
    expect(await call("comment_delete", q, { commentId: c1.id })).toEqual({ ok: true });
    await ageComment(String(c3.id), 11);
    expect(await call("comment_delete", q, { commentId: c3.id })).toEqual({ ok: false, error: "EXPIRED" });
    await admin("public.admin_ack_feedback($1, $2)", [[], [c2.id]]);
    expect(await call("comment_delete", q, { commentId: c2.id })).toEqual({ ok: false, error: "ACKED" });
    const cs = projectOf(await call("read", q), q.pid).comments as J[];
    expect(cs.map((c) => [c.id, c.deleted, c.body, c.can_delete])).toEqual([
      [c3.id, false, "오래된 의견", false], [c1.id, true, null, false], [c2.id, false, "<b>자료</b> 의견", false],
    ]);
    expect(JSON.stringify(cs)).not.toMatch(/client_hash|[0-9a-f]{64}/);
  });

  it("관리자 답글은 고객에게 「admin」으로 보이고, 관리자가 숨긴 글은 고객에게 삭제로 보인다", async () => {
    const q = await inquiry();
    const c = await call("comment", q, { projectId: q.pid, body: "부적절한 글" });
    const reply = await admin<string>("public.admin_reply_feedback($1, $2, $3)", [q.pid, null, "확인했습니다"]);
    await admin("public.admin_hide_feedback_comment($1)", [c.id]);
    const cs = projectOf(await call("read", q), q.pid).comments as J[];
    expect(cs.map((x) => [x.id, x.author, x.deleted, x.body])).toEqual([[c.id, "client", true, null], [reply, "admin", false, "확인했습니다"]]);
    await expectDbError(admin("public.admin_reply_feedback($1, $2, $3)", [q.pid, null, " "]), /VALIDATION/);
    const fb = await admin<J>("public.admin_get_project_feedback($1)", [q.pid]);
    // 관리자가 숨긴 글은 관리자에게 본문이 보인다
    expect((fb.comments as J[]).find((x) => x.id === c.id)).toMatchObject({ body: "부적절한 글", deleted_by: "admin" });
  });
});

describe("관리자", () => {
  it("받은 의견함·확인·전체 승인 표시(단계는 바꾸지 않는다)", async () => {
    const q = await inquiry();
    const a1 = await item(q.pid, { title: "결과 A" });
    const a2 = await item(q.pid, { kind: "image", title: "결과 B" });
    const r1 = await call("review", q, { itemId: a1.id, revision: a1.revision, action: "approve" });
    let fb = await admin<J>("public.admin_get_project_feedback($1)", [q.pid]);
    expect(fb.all_approved).toBe(false);
    const r2 = await call("review", q, { itemId: a2.id, revision: a2.revision, action: "approve" });
    fb = await admin<J>("public.admin_get_project_feedback($1)", [q.pid]);
    expect(fb.all_approved).toBe(true);
    const inbox = await admin<J>("public.admin_list_feedback_inbox(200)");
    const mine = (inbox.items as J[]).filter((x) => x.project_id === q.pid);
    expect(mine.map((x) => [x.kind, x.item_title, x.ref_code])).toEqual([["review", "결과 A", q.ref], ["review", "결과 B", q.ref]]);
    const before = Number(inbox.total);
    expect(await admin<number>("public.admin_ack_feedback($1, $2)", [[r1.id, r2.id, r2.id], []])).toBe(2);
    expect(await admin<number>("public.admin_ack_feedback($1, $2)", [[r1.id], []])).toBe(0);
    expect(Number((await admin<J>("public.admin_list_feedback_inbox(200)")).total)).toBe(before - 2);
    const stage = await one<{ stage: string }>(db, "select stage from app.request_projects where id = $1", [q.pid]);
    expect(stage.stage).toBe("received");
    await expectDbError(admin("public.admin_get_project_feedback($1)", [randomUUID()]), /NOT_FOUND/);
  });
});

describe("기록 보호", () => {
  it("의견 기록은 고치거나 지울 수 없고, 상담이 지워지면 함께 지워진다(기록 표는 남는다)", async () => {
    const q = await inquiry();
    const it1 = await item(q.pid);
    const r = await call("review", q, { itemId: it1.id, revision: it1.revision, action: "approve" });
    const c = await call("comment", q, { projectId: q.pid, itemId: it1.id, body: "의견" });
    await expectDbError(db.query("update app.request_item_reviews set action = 'revise', note = 'x' where id = $1", [r.id]), /FORBIDDEN/);
    await expectDbError(db.query("delete from app.request_item_reviews where id = $1", [r.id]), /FORBIDDEN/);
    await expectDbError(db.query("update app.request_feedback_comments set body = '바꿈' where id = $1", [c.id]), /FORBIDDEN/);
    await expectDbError(db.query("delete from app.request_feedback_comments where id = $1", [c.id]), /FORBIDDEN/);
    await expectDbError(db.query("delete from app.request_feedback_log where project_id = $1", [q.pid]), /FORBIDDEN/);
    await db.query("delete from public.public_inquiries where id = $1", [q.iid]);
    const left = await one<{ r: number; c: number; l: number }>(db,
      `select (select count(*) from app.request_item_reviews where project_id = $1)::int as r,
              (select count(*) from app.request_feedback_comments where project_id = $1)::int as c,
              (select count(*) from app.request_feedback_log where project_id = $1)::int as l`, [q.pid]);
    expect(left).toEqual({ r: 0, c: 0, l: 2 });
  });
});

describe("쓰기 제한", () => {
  it("한 상담 10분에 20번까지, 21번째는 RATE_LIMITED", async () => {
    const q = await inquiry();
    for (let i = 0; i < 20; i++) expect((await call("comment", q, { projectId: q.pid, body: `의견 ${i}` })).ok).toBe(true);
    expect(await call("comment", q, { projectId: q.pid, body: "21번째" })).toEqual({ ok: false, error: "RATE_LIMITED" });
    // 읽기는 막지 않는다
    expect((await call("read", q)).ok).toBe(true);
  });
});

describe("관리자 알림", () => {
  it("의견 여러 개는 30분 안 한 줄(건수만 올림), 카카오는 넣지 않음, 가져가기에 kind·item_count", async () => {
    const s = await admin<J>("public.admin_get_notify_settings()");
    await admin("public.admin_set_notify_settings($1, $2, $3, $4, $5, $6)", [true, true, true, ["ops@example.test"], ["01012345678"], s.revision]);
    const q = await inquiry();
    await db.query("delete from app.notify_outbox where inquiry_id = $1", [q.iid]);  // 새 상담 알림은 이 시험과 상관없다
    const it1 = await item(q.pid);
    await call("review", q, { itemId: it1.id, revision: it1.revision, action: "approve" });
    await call("comment", q, { projectId: q.pid, body: "본문은 알림에 나오면 안 됨" });
    await call("comment", q, { projectId: q.pid, itemId: it1.id, body: "두 번째" });
    const rows = (await db.query<{ channel: string; kind: string; item_count: number; summary: string }>(
      "select channel, kind, item_count, summary from app.notify_outbox where inquiry_id = $1 order by channel", [q.iid])).rows;
    expect(rows).toEqual([
      { channel: "email", kind: "client_feedback", item_count: 3, summary: "고객 의견" },
      { channel: "sms", kind: "client_feedback", item_count: 3, summary: "고객 의견" },
    ]);
    const at = Date.now();
    const nonce = randomUUID();
    const got = await asUser(db, null, (tx) => tx.query<J>("select * from public.notify_claim($1, 50, $2, $3, $4)", [["email"], at, nonce, sign(`notify_claim|${at}|${nonce}|email|50`)])).then((r) => r.rows);
    expect(got.filter((g) => g.ref_code === q.ref).map((g) => [g.kind, g.item_count])).toEqual([["client_feedback", 3]]);
    // 가져간 뒤의 의견은 새 줄로(이메일은 sending 이라 묶지 않음, 문자는 아직 pending 이라 묶음)
    await call("comment", q, { projectId: q.pid, body: "네 번째" });
    const after = (await db.query<{ channel: string; item_count: number; status: string }>(
      "select channel, item_count, status from app.notify_outbox where inquiry_id = $1 order by channel, status", [q.iid])).rows;
    expect(after).toEqual([
      { channel: "email", item_count: 1, status: "pending" },
      { channel: "email", item_count: 3, status: "sending" },
      { channel: "sms", item_count: 4, status: "pending" },
    ]);
  });
});
