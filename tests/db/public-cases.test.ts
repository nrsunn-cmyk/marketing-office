// FLOW-B-IMPL-01 (20261210003000): 공개 사례·고객 공개 동의·공개 버킷(합성 데이터)
import { createHmac, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
import { PUBLIC_INQUIRY_CONSENT_VERSION } from "@/features/public-inquiries/contract";
import { clientHashOf, signPublicInquiry } from "@/features/public-inquiries/server";
import { scopeSig } from "@/features/showcase/contract";
import { DENIED, asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let key: string;
let adminId: string;
let ownerId: string;
let ipSeq = 0;
const TEXT_VERSION = "case-consent-2026-12-10";
const FULL = { show_client_name: true, show_logo: true, show_images: true, show_industry: true, show_live_url: true };
const NONE = { show_client_name: false, show_logo: false, show_images: false, show_industry: false, show_live_url: false };

type J = Record<string, unknown>;
const admin = <T = J>(sql: string, params: unknown[] = [], uid = adminId) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const anon = <T = J>(sql: string, params: unknown[] = []) => asUser(db, null, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);

/** 공개 상담 1건 접수 → 의뢰 진행(프로젝트) id·접수번호·전화 끝 4자리 */
async function inquiry() {
  const s = ++ipSeq;
  const phone = `010-7300-${String(s).padStart(4, "0")}`;
  const payload = JSON.stringify({
    company_name: "공개 합성 상회", contact_name: "박합성", phone, services: ["홈페이지 제작"], other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const client = clientHashOf(key, `198.18.40.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const { ref_code } = await asUser(db, null, (tx) =>
    one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]),
  );
  const { pid } = await one<{ pid: string }>(db, "select p.id as pid from app.request_projects p join public.public_inquiries i on i.id = p.inquiry_id where i.ref_code = $1 limit 1", [ref_code]);
  return { ref: ref_code, last4: String(s).padStart(4, "0"), pid };
}

const sign = (msg: string) => createHmac("sha256", key).update(msg, "utf8").digest("hex");
let clientSeq = 0;
const newClient = () => clientHashOf(key, `198.18.41.${++clientSeq}`);

/** 고객 쓰기 RPC 서명 호출(앱 서버가 하는 일과 같은 형식) */
async function clientCall(kind: "requests" | "consent" | "withdraw", ref: string, last4: string, extra: { requestId?: string; scope?: J; textVersion?: string; consentId?: string } = {}, client = newClient()) {
  const at = Date.now();
  const nonce = randomUUID();
  const base = `public_case_${kind}|${at}|${nonce}|${client}|${ref}|${last4}`;
  if (kind === "requests") {
    return anon<J>("public.public_progress_case_requests($1, $2, $3, $4, $5, $6)", [ref, last4, client, at, nonce, sign(base)]);
  }
  if (kind === "consent") {
    const scope = JSON.stringify(extra.scope);
    const canon = scopeSig(extra.scope ?? {});
    const tv = extra.textVersion ?? TEXT_VERSION;
    return anon<J>("public.public_progress_case_consent($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
      ref, last4, client, at, nonce, sign(`${base}|${extra.requestId}|${canon}|${tv}`), extra.requestId, scope, tv,
    ]);
  }
  return anon<J>("public.public_progress_case_withdraw($1, $2, $3, $4, $5, $6, $7)", [ref, last4, client, at, nonce, sign(`${base}|${extra.consentId}`), extra.consentId]);
}

let slugSeq = 0;
const draft = (over: J = {}) => ({
  slug: `case-${++slugSeq}-a`, category: "website", title: "합성 홈페이지", tagline: "한 줄 소개", summary: "요약입니다",
  industry: "카페", period: "2주", deliverables: ["홈페이지"], live_url: null, preset_services: ["홈페이지 제작"], ...over,
});
const save = (id: string | null, rev: number | null, c: J) => admin<J>("public.admin_save_public_case($1, $2, $3)", [id, rev, JSON.stringify(c)]);
const put = (name: string, uid = adminId) => asUser(db, uid, (tx) => tx.query("insert into storage.objects (bucket_id, name, metadata) values ('public-cases', $1, $2)", [name, { size: 10, mimetype: "image/webp" }]));

/** 사진 1장 넣은 초안(연결 프로젝트 있음) */
async function draftWithCover(over: J = {}) {
  const q = await inquiry();
  const c0 = await save(null, null, draft({ project_id: q.pid, ...over }));
  const key1 = `${c0.id}/cover-${randomUUID().slice(0, 8)}.webp`;
  await put(key1);
  const c1 = await save(c0.id as string, c0.revision as number, { ...draft({ project_id: q.pid, ...over }), slug: c0.slug, cover_key: key1, cover_alt: "대표 사진" });
  return { q, c: c1, key1 };
}

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "pc-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "pc-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("권한", () => {
  it("익명·일반 로그인은 표를 직접 못 읽고, 익명 실행은 공개 2개·고객 3개뿐", async () => {
    for (const t of ["public_cases", "public_case_consent_requests", "public_case_consents", "public_case_log"]) {
      await expectDbError(asUser(db, null, (tx) => tx.query(`select * from app.${t}`)), /permission denied/);
      await expectDbError(asUser(db, ownerId, (tx) => tx.query(`select * from app.${t}`)), /permission denied/);
    }
    const fns = await db.query<{ name: string; anon: boolean; definer: boolean; cfg: string[] }>(
      `select p.proname as name, has_function_privilege('anon', p.oid, 'EXECUTE') as anon, p.prosecdef as definer, p.proconfig as cfg
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and (p.proname like '%public_case%' or p.proname like '%case_consent%' or p.proname like 'public_%_case%' or p.proname in ('public_list_cases', 'admin_orphan_case_images'))`,
    );
    expect(fns.rows.filter((f) => f.anon).map((f) => f.name).sort()).toEqual([
      "public_get_case", "public_list_cases", "public_progress_case_consent", "public_progress_case_requests", "public_progress_case_withdraw",
    ]);
    expect(fns.rows.length).toBe(15); // + client_case_consent(FLOW-D 계정 경로, 로그인만)
    for (const f of fns.rows) expect([f.name, f.definer, f.cfg]).toEqual([f.name, true, ['search_path=""']]);
  });
  it("관리자 RPC 는 일반 로그인 FORBIDDEN", async () => {
    await expectDbError(admin("public.admin_list_public_cases()", [], ownerId), /FORBIDDEN/);
    await expectDbError(save(null, null, draft()).then(() => admin("public.admin_save_public_case(null, null, $1)", [JSON.stringify(draft())], ownerId)), /FORBIDDEN/);
  });
  it("공개 버킷: 공개 읽기, 5MB·이미지 3형식. 사진은 관리자만, 있는 사례 폴더에만", async () => {
    expect(await one(db, "select public, file_size_limit::int as lim, allowed_mime_types as types from storage.buckets where id = 'public-cases'")).toEqual({
      public: true, lim: 5242880, types: ["image/webp", "image/jpeg", "image/png"],
    });
    const c = await save(null, null, draft());
    await put(`${c.id}/okname01.webp`);
    await expectDbError(put(`${c.id}/okname02.webp`, ownerId), DENIED);
    await expectDbError(put(`${randomUUID()}/okname03.webp`), DENIED);
    await expectDbError(put(`${c.id}/../x.webp`), DENIED);
    await expectDbError(put(`${c.id}/okname04.svg`), DENIED);
  });
});

describe("관리자 저장", () => {
  it("만들기·고치기(판 확인), 서비스 이름·https·사진 키 검사, 공개 중이면 못 고침", async () => {
    const c = await save(null, null, draft({ slug: "first-case" }));
    expect(c).toMatchObject({ status: "draft", revision: 1, slug: "first-case", has_valid_consent: false, remove_keys: [] });
    await expectDbError(save(c.id as string, 9, draft({ slug: "first-case" })), /CONFLICT/);
    await expectDbError(save(null, null, draft({ slug: "first-case" })), /이미 쓰는 주소/);
    await expectDbError(save(null, null, draft({ preset_services: ["없는 서비스"] })), /알 수 없는 서비스/);
    await expectDbError(save(null, null, draft({ live_url: "http://x.test" })), /VALIDATION/);
    await expectDbError(save(null, null, draft({ cover_key: "x/y.webp", cover_alt: "a" })), /먼저 저장/);
    await expectDbError(save(c.id as string, 1, { ...draft({ slug: "first-case" }), cover_key: `${c.id}/notuploaded.webp`, cover_alt: "a" }), /사진 정보/);
    const c2 = await save(c.id as string, 1, draft({ slug: "first-case", title: "바꾼 제목" }));
    expect(c2).toMatchObject({ revision: 2, title: "바꾼 제목" });
  });
  it("사진을 바꾸면 더 쓰지 않는 키를 돌려준다", async () => {
    const { c, key1 } = await draftWithCover();
    const key2 = `${c.id}/cover-new0001.webp`;
    await put(key2);
    const c2 = await save(c.id as string, c.revision as number, { ...draft(), slug: c.slug, project_id: c.project_id, cover_key: key2, cover_alt: "새 사진" });
    expect(c2.remove_keys).toEqual([key1]);
  });
});

describe("동의와 공개", () => {
  it("동의 없이는 공개 불가 → 고객이 진행 화면에서 요청을 보고 동의 → 관리자 공개 → 익명 목록·상세에 공개 칸만", async () => {
    const { q, c } = await draftWithCover({ live_url: "https://cafe.example.test" });
    await expectDbError(admin("public.admin_publish_public_case($1, $2)", [c.id, c.revision]), /NO_CONSENT/);
    const { request_id } = await admin<{ request_id: string }>("public.admin_request_case_consent($1, $2)", [c.id, JSON.stringify(FULL)]);

    const seen = await clientCall("requests", q.ref, q.last4);
    expect(seen).toMatchObject({ ok: true, consent_text_version: TEXT_VERSION });
    const reqs = seen.requests as J[];
    expect(reqs).toHaveLength(1);
    expect(reqs[0]).toMatchObject({ id: request_id, requested_scope: FULL, preview: { slug: c.slug, title: "합성 홈페이지", live_url: "https://cafe.example.test" } });

    expect(await clientCall("consent", q.ref, q.last4, { requestId: request_id, scope: FULL })).toMatchObject({ ok: true });
    expect(await clientCall("consent", q.ref, q.last4, { requestId: request_id, scope: FULL })).toEqual({ ok: false, error: "EXPIRED" }); // 답한 요청

    const pub = await admin<J>("public.admin_publish_public_case($1, $2)", [c.id, c.revision]);
    expect(pub).toMatchObject({ status: "published", has_valid_consent: true });

    const list = await anon<J[]>("public.public_list_cases()");
    const mine = list.find((x) => x.slug === c.slug)!;
    expect(mine).toMatchObject({ title: "합성 홈페이지", cover_alt: "대표 사진", live_url: "https://cafe.example.test" });
    expect(Object.keys(mine).sort()).toEqual(
      ["category", "cover_alt", "cover_key", "deliverables", "gallery", "industry", "live_url", "period", "preset_other", "preset_services", "published_at", "slug", "summary", "tagline", "title"],
    );
    expect(await anon("public.public_get_case($1)", [String(c.slug).toUpperCase()])).toMatchObject({ slug: c.slug });
    expect(await anon("public.public_list_cases('logo')")).toEqual([]);
    // 공개 중에는 못 고친다
    await expectDbError(save(c.id as string, c.revision as number, { ...draft(), slug: c.slug }), /공개 중인 사례는 고칠 수 없습니다/);
  });
  it("범위: 고객은 줄이기만, 범위 밖 칸이 있으면 공개 거절, 사진 동의 없으면 공개 불가", async () => {
    const { q, c } = await draftWithCover({ live_url: "https://shop.example.test" });
    const half = { ...FULL, show_live_url: false };
    const { request_id } = await admin<{ request_id: string }>("public.admin_request_case_consent($1, $2)", [c.id, JSON.stringify(half)]);
    expect(await clientCall("consent", q.ref, q.last4, { requestId: request_id, scope: FULL })).toEqual({ ok: false, error: "INVALID" }); // 넓히기
    expect(await clientCall("consent", q.ref, q.last4, { requestId: request_id, scope: { show_images: true } })).toEqual({ ok: false, error: "INVALID" }); // 칸 빠짐
    expect(await clientCall("consent", q.ref, q.last4, { requestId: request_id, scope: half, textVersion: "old" })).toEqual({ ok: false, error: "STALE_TEXT" });
    expect(await clientCall("consent", q.ref, q.last4, { requestId: request_id, scope: half })).toMatchObject({ ok: true });
    await expectDbError(admin("public.admin_publish_public_case($1, $2)", [c.id, c.revision]), /실제 주소 공개 동의가 없습니다/);

    const { c: c2, q: q2 } = await draftWithCover();
    await admin("public.admin_record_case_consent($1, $2, $3)", [c2.id, JSON.stringify(NONE), "2026-12-10 메일 회신"]);
    await expectDbError(admin("public.admin_publish_public_case($1, $2)", [c2.id, c2.revision]), /사진 공개 동의가 없어/);
    expect(q2.ref).toBeTruthy();
  });
  it("동의 뒤 사례를 고치면 그 동의로는 공개 못 함(판 고정), 열린 요청도 닫힌다", async () => {
    const { q, c } = await draftWithCover();
    const { request_id } = await admin<{ request_id: string }>("public.admin_request_case_consent($1, $2)", [c.id, JSON.stringify(FULL)]);
    const c2 = await save(c.id as string, c.revision as number, { ...draft(), slug: c.slug, project_id: c.project_id, cover_key: c.cover_key, cover_alt: "대표 사진", title: "몰래 바꿈" });
    expect(await clientCall("consent", q.ref, q.last4, { requestId: request_id, scope: FULL })).toEqual({ ok: false, error: "EXPIRED" });
    await admin("public.admin_record_case_consent($1, $2, $3)", [c.id, JSON.stringify(FULL), "전화 동의 2026-12-10"]);
    const c3 = await save(c.id as string, c2.revision as number, { ...draft(), slug: c.slug, project_id: c.project_id, cover_key: c.cover_key, cover_alt: "대표 사진", title: "또 바꿈" });
    await expectDbError(admin("public.admin_publish_public_case($1, $2)", [c.id, c3.revision]), /NO_CONSENT/);
  });
  it("관리자 기록 동의는 근거 필수", async () => {
    const { c } = await draftWithCover();
    await expectDbError(admin("public.admin_record_case_consent($1, $2, $3)", [c.id, JSON.stringify(FULL), "  "]), /근거/);
    await expectDbError(admin("public.admin_record_case_consent($1, $2, $3)", [c.id, JSON.stringify({ ...FULL, extra: true }), "메일"]), /공개 범위 형식/);
  });
});

describe("고객 쪽 보호", () => {
  it("남의 요청·남의 동의는 「찾을 수 없음」, 틀린 4자리는 NOT_FOUND(잠금 기록)", async () => {
    const a = await inquiry();
    const { q: b, c } = await draftWithCover();
    const { request_id } = await admin<{ request_id: string }>("public.admin_request_case_consent($1, $2)", [c.id, JSON.stringify(FULL)]);
    expect((await clientCall("requests", a.ref, a.last4)).requests).toEqual([]);
    expect(await clientCall("consent", a.ref, a.last4, { requestId: request_id, scope: FULL })).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await clientCall("consent", b.ref, "0000", { requestId: request_id, scope: FULL })).toEqual({ ok: false, error: "NOT_FOUND" });
    const ok = await clientCall("consent", b.ref, b.last4, { requestId: request_id, scope: FULL });
    expect(await clientCall("withdraw", a.ref, a.last4, { consentId: ok.consent_id as string })).toEqual({ ok: false, error: "NOT_FOUND" });
  });
  it("서명: 틀린 서명·다시 쓴 nonce·5분 넘은 시각 거절", async () => {
    const q = await inquiry();
    const client = newClient();
    const at = Date.now();
    const nonce = randomUUID();
    const msg = `public_case_requests|${at}|${nonce}|${client}|${q.ref}|${q.last4}`;
    await expectDbError(anon("public.public_progress_case_requests($1, $2, $3, $4, $5, $6)", [q.ref, q.last4, client, at, nonce, "0".repeat(64)]), /BAD_SIGNATURE/);
    await anon("public.public_progress_case_requests($1, $2, $3, $4, $5, $6)", [q.ref, q.last4, client, at, nonce, sign(msg)]);
    await expectDbError(anon("public.public_progress_case_requests($1, $2, $3, $4, $5, $6)", [q.ref, q.last4, client, at, nonce, sign(msg)]), /이미 처리한 요청/);
    const old = at - 400_000;
    const n2 = randomUUID();
    await expectDbError(
      anon("public.public_progress_case_requests($1, $2, $3, $4, $5, $6)", [q.ref, q.last4, client, old, n2, sign(`public_case_requests|${old}|${n2}|${client}|${q.ref}|${q.last4}`)]),
      /너무 오래/,
    );
  });
  it("같은 접속자가 여러 번 틀리면 잠긴다(진행 조회와 같은 잠금)", async () => {
    const q = await inquiry();
    const client = newClient();
    const results: unknown[] = [];
    for (let i = 0; i < 12; i++) results.push((await clientCall("requests", q.ref, "9999", {}, client)).error);
    expect(results).toContain("RATE_LIMITED");
  });
});

describe("철회와 내림", () => {
  async function published() {
    const { q, c, key1 } = await draftWithCover();
    const { request_id } = await admin<{ request_id: string }>("public.admin_request_case_consent($1, $2)", [c.id, JSON.stringify(FULL)]);
    const k = await clientCall("consent", q.ref, q.last4, { requestId: request_id, scope: FULL });
    await admin("public.admin_publish_public_case($1, $2)", [c.id, c.revision]);
    return { q, c, key1, consentId: k.consent_id as string };
  }
  it("고객 철회 → 바로 내림, 사진 키 비우고 지울 키 돌려줌, 익명에게 안 보임, 기록 남음", async () => {
    const { q, c, key1, consentId } = await published();
    expect(((await clientCall("requests", q.ref, q.last4)).consents as J[]).map((x) => x.id)).toEqual([consentId]);
    expect(await clientCall("withdraw", q.ref, q.last4, { consentId })).toEqual({ ok: true, remove_keys: [key1] });
    expect(await anon("public.public_get_case($1)", [c.slug])).toBeNull();
    const d = await admin<J>("public.admin_get_public_case($1)", [c.id]);
    expect(d).toMatchObject({ status: "withdrawn", cover_key: null, gallery: [], has_valid_consent: false });
    expect((d.log as J[]).map((l) => l.action)).toEqual(["create", "edit", "consent_request", "consent", "publish", "consent_withdraw", "take_down"]);
    expect((d.consents as J[])[0]).toMatchObject({ withdraw_actor: "client" });
    expect(await clientCall("withdraw", q.ref, q.last4, { consentId })).toEqual({ ok: false, error: "NOT_FOUND" });
  });
  it("관리자 내림·관리자 철회 기록도 지울 키를 돌려준다. 내린 뒤 고치면 초안, 다시 공개하려면 새 동의", async () => {
    const a = await published();
    expect(await admin("public.admin_withdraw_public_case($1, $2)", [a.c.id, "오타"])).toEqual({ remove_keys: [a.key1] });
    const d = await admin<J>("public.admin_get_public_case($1)", [a.c.id]);
    const e = await save(a.c.id as string, d.revision as number, { ...draft(), slug: a.c.slug, project_id: a.c.project_id });
    expect(e.status).toBe("draft");
    await expectDbError(admin("public.admin_publish_public_case($1, $2)", [a.c.id, e.revision]), /NO_CONSENT/);

    const b = await published();
    expect(await admin("public.admin_withdraw_case_consent($1, $2)", [b.consentId, "전화로 철회 요청"])).toEqual({ remove_keys: [b.key1] });
  });
  it("쓰이지 않는 사진 목록: 1시간 넘은 고아 사진만, 쓰는 사진·새 사진은 빼고, 일반 로그인 FORBIDDEN", async () => {
    const { q, c, key1, consentId } = await published();
    await clientCall("withdraw", q.ref, q.last4, { consentId }); // 고객 철회 → 키가 기록에서 빠짐(파일은 남음)
    const { c: other, key1: used } = await draftWithCover();
    const fresh = `${other.id}/fresh0001.webp`;
    await put(fresh);
    await db.query("update storage.objects set created_at = now() - interval '2 hours' where bucket_id = 'public-cases' and name <> $1", [fresh]);
    const orphans = await admin<string[]>("public.admin_orphan_case_images()");
    expect(orphans).toContain(key1);
    expect(orphans).not.toContain(used);
    expect(orphans).not.toContain(fresh);
    expect(c.id).toBeTruthy();
    await expectDbError(admin("public.admin_orphan_case_images()", [], ownerId), /FORBIDDEN/);
  });
  it("기록은 고칠 수 없고, 동의는 지울 수 없으며 철회 표시만 한 번", async () => {
    const { c, consentId } = await published();
    await expectDbError(db.query("delete from app.public_case_log where case_id = $1", [c.id]), /고칠 수 없습니다/);
    await expectDbError(db.query("update app.public_case_log set note = 'x' where case_id = $1", [c.id]), /고칠 수 없습니다/);
    await expectDbError(db.query("delete from app.public_case_consents where id = $1", [consentId]), /지울 수 없습니다/);
    await expectDbError(db.query("update app.public_case_consents set scope = '{}'::jsonb where id = $1", [consentId]), /철회 표시만/);
    await db.query("update app.public_case_consents set withdrawn_at = now(), withdraw_actor = 'admin' where id = $1", [consentId]);
    await expectDbError(db.query("update app.public_case_consents set withdraw_note = '나중' where id = $1", [consentId]), /철회 표시만/);
  });
});
