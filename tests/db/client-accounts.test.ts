// FLOW-D-IMPL-01: 고객 초대 가입·고객 계정(20261211002000)
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { asUser, autoClientConsent, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

vi.mock("server-only", () => ({}));
const { PUBLIC_INQUIRY_CONSENT_VERSION } = await import("@/features/public-inquiries/contract");
const { clientHashOf, signPublicInquiry } = await import("@/features/public-inquiries/server");

type Json = Record<string, unknown>;
let db: Db;
let key: string;
let adminId: string;
let staffId: string;
let seq = 0;

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const newToken = () => sha(randomBytes(32).toString("base64url"));
const rpc = <T = Json>(uid: string | null, sql: string, params: unknown[] = []) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);

async function inquiry() {
  seq += 1;
  const phone = `010-7600-${String(1000 + seq)}`;
  const payload = JSON.stringify({
    company_name: `계정 합성 상회 ${seq}`, contact_name: "한합성", phone, services: ["로고 제작"], other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const ch = clientHashOf(key, `198.18.70.${seq}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, ch, at, nonce, signPublicInquiry(key, at, nonce, ch, payload)]));
  const { id, pid } = await one<{ id: string; pid: string }>(db, "select i.id, p.id as pid from public.public_inquiries i join app.request_projects p on p.inquiry_id = i.id where i.ref_code = $1", [r.ref_code]);
  return { id, pid, ref: r.ref_code, last4: String(1000 + seq) };
}

/** 관리자가 초대 → 고객이 가입(이메일 확인까지) → 수락. 돌려줌: 고객 user id */
async function joinAsClient(inquiryId: string, email: string) {
  const token = newToken();
  await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [inquiryId, email, token]);
  const { id } = await one<{ id: string }>(db, "insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id", [email]);
  expect(await rpc(id, "public.accept_client_invite($1)", [token])).toMatchObject({ ok: true, inquiry_id: inquiryId });
  return id;
}

beforeAll(async () => {
  db = await createDb();
  await autoClientConsent(db);
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "ca-admin@example.test")).userId;
  staffId = (await seedOwner(db, "ca-staff@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("권한", () => {
  it("표는 직접 못 읽고, 익명은 초대 확인만, 고객 함수는 로그인만", async () => {
    for (const t of ["client_accounts", "client_invites", "client_account_inquiries", "client_account_log"]) {
      await expectDbError(asUser(db, null, (tx) => tx.query(`select * from app.${t}`)), /permission denied/);
      await expectDbError(asUser(db, staffId, (tx) => tx.query(`select * from app.${t}`)), /permission denied/);
    }
    const fns = await db.query<{ name: string; anon: boolean; auth: boolean; definer: boolean; cfg: string[] | null }>(
      `select p.proname as name, has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth,
              p.prosecdef as definer, p.proconfig as cfg
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and (p.proname like 'client\\_%' or p.proname like '%client_invite%' or p.proname in ('my_client_account', 'admin_list_client_accounts', 'admin_unlink_client_account'))`,
    );
    expect(fns.rows).toHaveLength(17); // 로그인 16 + 익명 초대 확인 1
    expect(fns.rows.filter((f) => f.anon).map((f) => f.name)).toEqual(["public_check_client_invite"]);
    for (const f of fns.rows) {
      expect(f.auth, f.name).toBe(true);
      expect(f.definer, f.name).toBe(true);
      expect(f.cfg, f.name).toEqual(['search_path=""']);
    }
    const internal = await db.query<{ name: string; x: boolean }>(
      `select p.proname as name, has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE') as x
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname in ('progress_json', 'fb_review', 'fb_review_cancel', 'fb_comment', 'fb_comment_delete', 'case_requests_json', 'case_consent', 'case_withdraw', 'client_gate', 'client_account_hash')`,
    );
    expect(internal.rows).toHaveLength(10);
    expect(internal.rows.filter((r) => r.x)).toEqual([]);
    // BACKEND-011(20261211011000): 기록 보호 트리거 함수도 다른 트리거 함수처럼 실행 권한 회수
    const trig = await one<{ anon: boolean; auth: boolean }>(db,
      "select has_function_privilege('anon', 'app.client_account_log_immutable()', 'EXECUTE') as anon, has_function_privilege('authenticated', 'app.client_account_log_immutable()', 'EXECUTE') as auth");
    expect(trig).toEqual({ anon: false, auth: false });
  });
});

describe("가입 허용", () => {
  it("열린 초대 이메일만 새로 가입, 초대 없거나 기한 지난 이메일은 거절, 기존 허용 목록은 그대로", async () => {
    const q = await inquiry();
    await expectDbError(db.query("insert into auth.users (email) values ('ca-none@example.test')"), /SIGNUP_NOT_ALLOWED/);
    await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "CA-New@Example.test", newToken()]);
    await db.query("insert into auth.users (email) values ('ca-new@example.test')");
    const old = await rpc<{ id: string }>(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-old@example.test", newToken()]);
    await db.query("update app.client_invites set expires_at = now() - interval '1 minute' where id = $1", [old.id]);
    await expectDbError(db.query("insert into auth.users (email) values ('ca-old@example.test')"), /SIGNUP_NOT_ALLOWED/);
    await db.query("insert into public.signup_allowlist (email) values ('ca-list@example.test')");
    await db.query("insert into auth.users (email) values ('ca-list@example.test')");
  });
});

describe("수락", () => {
  it("같은 이메일·확인 마친 계정만, 틀리면 5번째에 초대가 닫힘, 두 번 수락 안 됨", async () => {
    const q = await inquiry();
    const token = newToken();
    await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-a@example.test", token]);
    expect(await rpc(null, "public.public_check_client_invite($1)", [token])).toEqual({ ok: true, email_masked: "c***@example.test", company_name: expect.stringContaining("계정 합성 상회") });
    expect(await rpc(null, "public.public_check_client_invite($1)", [newToken()])).toEqual({ ok: false });
    const { id: me } = await one<{ id: string }>(db, "insert into auth.users (email) values ('ca-a@example.test') returning id");
    expect(await rpc(me, "public.accept_client_invite($1)", [token])).toEqual({ ok: false, error: "INVALID" }); // 이메일 확인 전
    await db.query("update auth.users set email_confirmed_at = now() where id = $1", [me]);
    expect(await rpc(me, "public.accept_client_invite($1)", [token])).toEqual({ ok: true, inquiry_id: q.id, ref_code: q.ref });
    expect(await rpc(me, "public.accept_client_invite($1)", [token])).toEqual({ ok: false, error: "INVALID" });
    expect(await rpc(me, "public.my_client_account()")).toEqual({ client: true, display_name: "한합성", suspended: false });
    expect(await rpc(staffId, "public.my_client_account()")).toEqual({ client: false });

    const t2 = newToken();
    await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-b@example.test", t2]);
    for (let n = 1; n <= 5; n++) expect(await rpc(me, "public.accept_client_invite($1)", [t2])).toEqual({ ok: false, error: "INVALID" });
    expect((await one<{ status: string; attempts: number }>(db, "select status, attempts from app.client_invites where email = 'ca-b@example.test'"))).toEqual({ status: "revoked", attempts: 5 });
    expect(await rpc(null, "public.public_check_client_invite($1)", [t2])).toEqual({ ok: false });
  });

  it("업무 계정은 STAFF_ACCOUNT·관리자는 초대 자체가 안 됨, 상담당 5개까지", async () => {
    const q = await inquiry();
    await expectDbError(rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-staff@example.test", newToken()]), /업무 계정 이메일/);
    // 초대 뒤 업무실을 만든 경우(수락 시점 확인)
    const token = newToken();
    await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-later@example.test", token]);
    const { id } = await one<{ id: string }>(db, "insert into auth.users (email, email_confirmed_at) values ('ca-later@example.test', now()) returning id");
    await db.query("insert into workspaces (owner_user_id, name) values ($1, '나중 업무실')", [id]);
    expect(await rpc(id, "public.accept_client_invite($1)", [token])).toEqual({ ok: false, error: "STAFF_ACCOUNT" });

    for (let n = 1; n <= 5; n++) await joinAsClient(q.id, `ca-five${n}@example.test`);
    await expectDbError(rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-six@example.test", newToken()]), /5개까지/);
    await expectDbError(rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-five1@example.test", newToken()]), /이미 이 상담에 연결/);
  });
});

describe("업무와 가르기", () => {
  it("고객은 업무실을 만들 수 없고 업무 표·관리자 함수가 막힌다", async () => {
    const q = await inquiry();
    const me = await joinAsClient(q.id, "ca-split@example.test");
    await expectDbError(asUser(db, me, (tx) => tx.query("select public.setup_workspace('고객 업무실', '고객 법인')")), /CLIENT_ACCOUNT/);
    await expectDbError(db.query("insert into workspaces (owner_user_id, name) values ($1, '우회')", [me]), /CLIENT_ACCOUNT/);
    expect((await asUser(db, me, (tx) => tx.query("select * from clients"))).rows).toEqual([]);
    await expectDbError(rpc(me, "public.admin_list_client_accounts($1)", [q.id]), /FORBIDDEN|permission denied|NOT_ADMIN/);
    expect(await rpc(staffId, "public.client_my_progress()")).toEqual({ ok: false, error: "NOT_CLIENT" });
  });
});

describe("고객 경로", () => {
  it("접수번호 경로와 같은 진행 정보, 의견 쓰기, 남의 상담·끊긴 연결은 NOT_FOUND, 정지는 SUSPENDED", async () => {
    const q = await inquiry();
    const other = await inquiry();
    const item = await rpc<{ id: string; revision: number }>(adminId, "public.admin_save_request_project_item($1, null, $2)", [q.pid, JSON.stringify({ kind: "deliverable", title: "시안", client_visible: true })]);
    const me = await joinAsClient(q.id, "ca-path@example.test");

    const client = clientHashOf(key, "198.18.71.1");
    const at = Date.now();
    const nonce = randomUUID();
    const sig = createHmac("sha256", key).update(`public_progress_lookup|${at}|${nonce}|${client}|${q.ref}|${q.last4}`, "utf8").digest("hex");
    const byRef = await rpc<Json>(null, "public.public_lookup_progress($1, $2, $3, $4, $5, $6)", [q.ref, q.last4, client, at, nonce, sig]);
    const mine = await rpc<{ ok: boolean; inquiries: Json[] }>(me, "public.client_my_progress()");
    expect(mine.inquiries).toHaveLength(1);
    const rest = { ...byRef };
    delete rest.ok;
    expect(mine.inquiries[0]).toEqual({ inquiry_id: q.id, ...rest });

    expect(await rpc(me, "public.client_review($1, $2, $3, 'approve', null)", [q.id, item.id, item.revision])).toMatchObject({ ok: true, state: "approved" });
    expect(await rpc(me, "public.client_comment($1, $2, null, $3)", [q.id, q.pid, "\n\t\u3000 "])).toEqual({ ok: false, error: "INVALID" });
    expect(await rpc(me, "public.client_review($1, $2, $3, 'revise', $4)", [q.id, item.id, item.revision, "\u3000\n"])).toEqual({ ok: false, error: "INVALID" });
    const cm = await rpc<{ ok: boolean; id: string }>(me, "public.client_comment($1, $2, null, '계정 댓글')", [q.id, q.pid]);
    expect(cm.ok).toBe(true);
    expect(await rpc(me, "public.client_comment_delete($1, $2)", [q.id, cm.id])).toEqual({ ok: true });
    const fb = await rpc<{ inquiries: { inquiry_id: string; projects: { items: { state: string }[] }[] }[] }>(me, "public.client_my_feedback()");
    expect(fb.inquiries[0]!.projects[0]!.items[0]!.state).toBe("approved");
    expect(await rpc(me, "public.client_case_requests()")).toMatchObject({ ok: true, inquiries: [{ inquiry_id: q.id, requests: [], consents: [] }] });
    // 기록·횟수 제한은 계정마다 고정된 구분 값으로
    const h = await one<{ n: number }>(db, "select count(distinct client_hash)::int as n from app.request_feedback_log where inquiry_id = $1", [q.id]);
    expect(h.n).toBe(1);

    expect(await rpc(me, "public.client_comment($1, $2, null, '남의 것')", [other.id, other.pid])).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await rpc(me, "public.client_comment($1, $2, null, '섞기')", [q.id, other.pid])).toEqual({ ok: false, error: "NOT_FOUND" });

    await rpc(adminId, "public.admin_suspend_account($1, null)", ["ca-path@example.test"]);
    expect(await rpc(me, "public.client_my_progress()")).toEqual({ ok: false, error: "SUSPENDED" });
    expect(await rpc(me, "public.client_review($1, $2, $3, 'approve', null)", [q.id, item.id, item.revision])).toEqual({ ok: false, error: "SUSPENDED" });
    await rpc(adminId, "public.admin_resume_account($1)", [me]);

    await rpc(adminId, "public.admin_unlink_client_account($1, $2)", [me, q.id]);
    expect(await rpc(me, "public.client_my_progress()")).toEqual({ ok: true, inquiries: [] });
    expect(await rpc(me, "public.client_comment($1, $2, null, '끊긴 뒤')", [q.id, q.pid])).toEqual({ ok: false, error: "NOT_FOUND" });
    // 다시 초대하면 같은 계정에 연결이 되살아난다(가입은 다시 안 함)
    const t = newToken();
    await rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-path@example.test", t]);
    expect(await rpc(me, "public.accept_client_invite($1)", [t])).toMatchObject({ ok: true });
    expect((await rpc<{ inquiries: Json[] }>(me, "public.client_my_progress()")).inquiries).toHaveLength(1);
  });
});

describe("파일 받기", () => {
  it("연결된 의뢰의 공개 파일만. 남의 의뢰·섞기·비공개·숨김·파일 없음은 NOT_FOUND, 업무·정지 계정과 로그인 없는 호출은 거절", async () => {
    const q = await inquiry();
    const other = await inquiry();
    const add = async (pid: string, file: string | null) => {
      const i = await rpc<{ id: string }>(adminId, "public.admin_save_request_project_item($1, null, $2)", [pid, JSON.stringify({ kind: "deliverable", title: "시안", client_visible: true })]);
      if (file) await db.query("update app.request_project_items set file_key = $2, file_name = '시안.png', file_mime = 'image/png', file_bytes = 10 where id = $1", [i.id, file]);
      return i.id;
    };
    const mine = await add(q.pid, `${q.pid}/a.png`);
    const bare = await add(q.pid, null);
    const theirs = await add(other.pid, `${other.pid}/b.png`);
    const me = await joinAsClient(q.id, "ca-file@example.test");
    const get = (uid: string | null, inq: string | null, item: string) => rpc(uid, "public.client_progress_file($1, $2)", [inq, item]);
    const none = { ok: false, error: "NOT_FOUND" };

    expect(await get(me, q.id, mine)).toEqual({ ok: true, storage_key: `${q.pid}/a.png`, file_name: "시안.png" });
    for (const [inq, item] of [[q.id, theirs], [other.id, theirs], [other.id, mine], [null, mine], [q.id, bare], [q.id, randomUUID()]] as const)
      expect(await get(me, inq, item), `${inq} ${item}`).toEqual(none);
    expect(await get(staffId, q.id, mine)).toEqual({ ok: false, error: "NOT_CLIENT" });
    expect(await get(adminId, q.id, mine)).toEqual({ ok: false, error: "NOT_CLIENT" });
    await expectDbError(get(null, q.id, mine), /permission denied/);

    await db.query("update app.request_project_items set client_visible = false where id = $1", [mine]);
    expect(await get(me, q.id, mine)).toEqual(none);
    await db.query("update app.request_project_items set client_visible = true, hidden_at = now() where id = $1", [mine]);
    expect(await get(me, q.id, mine)).toEqual(none);
    await db.query("update app.request_project_items set hidden_at = null where id = $1", [mine]);
    expect(await get(me, q.id, mine)).toMatchObject({ ok: true });

    await rpc(adminId, "public.admin_suspend_account($1, null)", ["ca-file@example.test"]);
    expect(await get(me, q.id, mine)).toEqual({ ok: false, error: "SUSPENDED" });
    await rpc(adminId, "public.admin_resume_account($1)", [me]);
    await rpc(adminId, "public.admin_unlink_client_account($1, $2)", [me, q.id]);
    expect(await get(me, q.id, mine)).toEqual(none);
  });
});

describe("관리자", () => {
  it("초대 만들기·다시 만들기·취소·목록(이메일 가림)·기록 보호", async () => {
    const q = await inquiry();
    await expectDbError(rpc(staffId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "x@example.test", newToken()]), /FORBIDDEN|permission denied|NOT_ADMIN/);
    await expectDbError(rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "이메일아님", newToken()]), /이메일 형식/);
    await expectDbError(rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "x@example.test", "짧음"]), /토큰/);
    await expectDbError(rpc(adminId, "public.admin_create_client_invite($1, $2, $3)", [randomUUID(), "x@example.test", newToken()]), /NOT_FOUND/);
    const a = await rpc<{ id: string; expires_at: string }>(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-adm@example.test", newToken()]);
    expect(new Date(a.expires_at).getTime() - Date.now()).toBeGreaterThan(6.9 * 86400_000);
    const b = await rpc<{ id: string }>(adminId, "public.admin_create_client_invite($1, $2, $3)", [q.id, "ca-adm@example.test", newToken()]);
    await rpc(adminId, "public.admin_revoke_client_invite($1)", [b.id]);
    await expectDbError(rpc(adminId, "public.admin_revoke_client_invite($1)", [b.id]), /NOT_FOUND/);
    const me = await joinAsClient(q.id, "ca-adm2@example.test");
    const list = await rpc<{ accounts: Json[]; invites: Json[] }>(adminId, "public.admin_list_client_accounts($1)", [q.id]);
    expect(list.accounts).toEqual([expect.objectContaining({ user_id: me, email_masked: "c***@example.test", display_name: "한합성", suspended: false, unlinked_at: null })]);
    expect(list.invites.map((v) => v.status)).toEqual(["accepted", "revoked", "revoked"]);
    expect(JSON.stringify(list)).not.toContain("ca-adm");
    await expectDbError(rpc(adminId, "public.admin_unlink_client_account($1, $2)", [me, randomUUID()]), /NOT_FOUND/);

    const log = await db.query<{ action: string }>("select action from app.client_account_log where inquiry_id = $1 order by at, action", [q.id]);
    expect(log.rows.map((r) => r.action).sort()).toEqual(["invite_accept", "invite_create", "invite_create", "invite_create", "invite_revoke"]);
    await expectDbError(db.query("update app.client_account_log set actor = 'admin'"), /IMMUTABLE/);
    await expectDbError(db.query("delete from app.client_account_log"), /IMMUTABLE/);
    // 상담이 지워지면 초대·연결은 지워지고 기록은 남는다
    await db.query("delete from public.public_inquiries where id = $1", [q.id]);
    expect((await one<{ n: number }>(db, "select count(*)::int as n from app.client_invites where inquiry_id = $1", [q.id])).n).toBe(0);
    expect((await one<{ n: number }>(db, "select count(*)::int as n from app.client_account_log where inquiry_id = $1", [q.id])).n).toBe(5);
  });
});
