// CLIENT-PROGRESS-01 P1 (20261201004000): 고객 신청 프로젝트 진행 관리(합성 데이터)
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
let seq = 0;

type Json = Record<string, unknown>;
type Project = { id: string; inquiry_id: string; kind: string; title: string; stage: string; revision: number; docs_total: number; docs_received: number; items_total: number };

async function submit(services: string[] = ["홈페이지 제작", "로고 제작", "음악 제작"], extra: Record<string, string> = {}) {
  const s = ++seq;
  const phone = `010-7300-${String(1000 + s)}`;
  const payload = JSON.stringify({
    company_name: "진행 합성 상회", contact_name: "김합성", phone, services, other_service: "",
    message: "비밀 요청 내용", reference_url: "", desired_timeline: "", budget_range: "",
    privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION, ...extra,
  });
  const client = clientHashOf(key, `198.18.1.${s}`);
  const at = Date.now();
  const nonce = randomUUID();
  const r = await asUser(db, null, (tx) =>
    one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)]),
  );
  const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [r.ref_code]);
  return { id, ref: r.ref_code, last4: String(1000 + s) };
}

const admin = <T>(sql: string, params: unknown[] = [], uid = adminId) => asUser(db, uid, (tx) => one<{ r: T }>(tx, `select ${sql} as r`, params)).then((x) => x.r);
const projectsOf = (inquiryId: string) =>
  admin<{ items: Project[]; counts: Record<string, number>; stale: number }>("public.admin_list_request_projects(null, null, $1)", [inquiryId]).then((x) => x.items);
const setStage = (p: Project, stage: string, note: string | null = null) => admin<Project>("public.admin_set_request_project_stage($1, $2, $3, $4)", [p.id, stage, note, p.revision]);
const statusOf = (id: string) => one<{ status: string }>(db, "select status from public.public_inquiries where id = $1", [id]).then((x) => x.status);

function lookup(ref: string, last4: string, ip = "203.0.113.9", opts: { badSig?: boolean; role?: string | null } = {}) {
  const client = clientHashOf(key, ip);
  const at = Date.now();
  const nonce = randomUUID();
  const sig = createHmac("sha256", key).update(`public_progress_lookup|${at}|${nonce}|${client}|${ref}|${last4}`, "utf8").digest("hex");
  return asUser(db, opts.role ?? null, (tx) =>
    one<{ r: Json }>(tx, "select public.public_lookup_progress($1, $2, $3, $4, $5, $6) as r", [ref, last4, client, at, nonce, opts.badSig ? "0".repeat(64) : sig]),
  ).then((x) => x.r);
}

beforeAll(async () => {
  db = await createDb();
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "cp-admin@example.test")).userId;
  ownerId = (await seedOwner(db, "cp-owner@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

describe("권한", () => {
  it("새 표 5개: RLS 켜짐, 익명·로그인 직접 접근 불가", async () => {
    for (const t of ["request_projects", "request_project_stage_log", "request_project_items", "request_project_updates", "progress_lookup_attempts"]) {
      const r = await one<{ rls: boolean; a: boolean; u: boolean }>(
        db,
        `select c.relrowsecurity as rls, has_table_privilege('anon', c.oid, 'SELECT') as a, has_table_privilege('authenticated', c.oid, 'SELECT') as u
           from pg_class c where c.oid = ('app.' || $1)::regclass`,
        [t],
      );
      expect([t, r]).toEqual([t, { rls: true, a: false, u: false }]);
    }
  });
  it("관리자 RPC: 정의자·search_path 고정, 익명 불가, 일반 로그인은 FORBIDDEN", async () => {
    const sigs = [
      "public.admin_list_request_projects(text, text, uuid, integer, text)", // 006000 이 검색 인자를 더함
      "public.admin_get_request_project(uuid, boolean)", // 006000 이 숨긴 것 보기 인자를 더함
      "public.admin_save_request_project(uuid, uuid, text, text, integer)",
      "public.admin_set_request_project_stage(uuid, text, text, integer)",
      "public.admin_save_request_project_item(uuid, uuid, jsonb, integer)",
      "public.admin_save_request_project_update(uuid, uuid, jsonb, integer)",
      "public.admin_hide_request_project_record(text, uuid, integer)",
    ];
    for (const sig of sigs) {
      const p = await one<Json>(
        db,
        `select p.prosecdef as definer, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth from pg_proc p where p.oid = to_regprocedure($1)`,
        [sig],
      );
      expect([sig, p]).toEqual([sig, { definer: true, cfg: ['search_path=""'], anon: false, auth: true }]);
    }
    await expectDbError(asUser(db, ownerId, (tx) => tx.query("select public.admin_list_request_projects()")), /FORBIDDEN/);
    await expectDbError(asUser(db, null, (tx) => tx.query("select public.admin_list_request_projects()")), /permission denied/);
  });
  it("고객 조회 RPC: 정의자, 익명·로그인 모두 부를 수 있다(서명이 있어야 받는다)", async () => {
    const p = await one<Json>(
      db,
      `select p.prosecdef as definer, has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
         from pg_proc p where p.oid = to_regprocedure('public.public_lookup_progress(text, text, text, bigint, uuid, text)')`,
    );
    expect(p).toEqual({ definer: true, anon: true, auth: true });
  });
});

describe("접수 → 프로젝트 자동 생성", () => {
  it("고른 서비스마다 프로젝트 1개, 단계는 신청 접수, 이력 1줄", async () => {
    const q = await submit(["홈페이지 제작", "로고 제작", "프로그램 개발", "앱 개발", "음악 제작"]);
    const ps = await projectsOf(q.id);
    expect(ps.map((p) => [p.kind, p.title, p.stage]).sort()).toEqual(
      [
        ["app", "앱 개발", "received"],
        ["image", "로고 제작", "received"],
        ["music", "음악 제작", "received"],
        ["program", "프로그램 개발", "received"],
        ["website", "홈페이지 제작", "received"],
      ].sort(),
    );
    const log = await one<{ n: number }>(db, "select count(*)::int as n from app.request_project_stage_log l join app.request_projects p on p.id = l.project_id where p.inquiry_id = $1", [q.id]);
    expect(log.n).toBe(5);
  });
  it("기타는 「기타: 내용」 이름, 새 서비스 이름 대응", async () => {
    const q = await submit(["기타"], { other_service: "명함 디자인" });
    expect((await projectsOf(q.id)).map((p) => [p.kind, p.title])).toEqual([["other", "기타: 명함 디자인"]]);
    const codes = await one<{ c: string[] }>(db, "select array[app.public_inquiry_service_code('프로그램 개발'), app.public_inquiry_service_code('앱 개발'), app.public_inquiry_service_code('음악 제작')] as c");
    expect(codes.c).toEqual(["program", "app", "music"]);
  });
  it("허용하지 않은 서비스는 여전히 거절", async () => {
    await expectDbError(submit(["없는 서비스"]), /VALIDATION|services/);
  });
});

describe("단계 등록·수정", () => {
  it("앞뒤 어느 단계로든 바꾸고 이력이 남는다, 상담 상태가 따라온다", async () => {
    const q = await submit(["홈페이지 제작", "로고 제작"]);
    const [first, b] = await projectsOf(q.id).then((x) => x.sort((m, n) => m.title.localeCompare(n.title)));
    let a = first;
    a = await setStage(a, "consulting");
    expect(await statusOf(q.id)).toBe("contacted");
    a = await setStage(a, "in_progress", "계약금 입금 확인");
    expect(await statusOf(q.id)).toBe("quoted");
    a = await setStage(a, "quoted"); // 뒤로도 된다
    expect(a.stage).toBe("quoted");
    await setStage(b, "stopped");
    a = await setStage(a, "completed");
    expect(await statusOf(q.id)).toBe("closed"); // 남은 것이 모두 완료·종료
    const detail = await admin<{ stage_log: { from_stage: string | null; to_stage: string; note: string | null }[] }>("public.admin_get_request_project($1)", [a.id]);
    expect(detail.stage_log.map((l) => l.to_stage)).toEqual(["received", "consulting", "in_progress", "quoted", "completed"]);
    expect(detail.stage_log[2].note).toBe("계약금 입금 확인");
  });
  it("판 번호가 다르면 CONFLICT, 모르는 단계는 VALIDATION, 일반 로그인은 FORBIDDEN", async () => {
    const q = await submit(["음악 제작"]);
    const [p] = await projectsOf(q.id);
    await setStage(p, "consulting");
    await expectDbError(setStage(p, "quoted"), /CONFLICT/);
    await expectDbError(admin("public.admin_set_request_project_stage($1, $2, null, $3)", [p.id, "없는단계", p.revision + 1]), /VALIDATION/);
    await expectDbError(admin("public.admin_set_request_project_stage($1, 'quoted', null, $2)", [p.id, p.revision + 1], ownerId), /FORBIDDEN/);
  });
  it("기존 화면에서 상담 상태를 바꾸면 계약 전 프로젝트만 따라간다", async () => {
    const q = await submit(["홈페이지 제작", "로고 제작"]);
    const [a] = await projectsOf(q.id).then((x) => x.sort((m, n) => m.title.localeCompare(n.title)));
    await setStage(a, "contracted"); // 로고 제작 → 계약(상담 상태는 quoted 로)
    expect(await statusOf(q.id)).toBe("quoted");
    await admin("(select status from public.admin_set_public_inquiry_status($1, 'closed', 'quoted'))", [q.id]);
    const ps = await projectsOf(q.id);
    expect(ps.map((p) => [p.title, p.stage]).sort()).toEqual([["로고 제작", "contracted"], ["홈페이지 제작", "stopped"]]);
  });
  it("프로젝트 더하기·이름 고치기", async () => {
    const q = await submit(["홈페이지 제작"]);
    const added = await admin<Project>("public.admin_save_request_project(null, $1, 'app', '주문 앱', null)", [q.id]);
    expect([added.kind, added.title, added.stage]).toEqual(["app", "주문 앱", "received"]);
    const renamed = await admin<Project>("public.admin_save_request_project($1, null, 'app', '주문·예약 앱', $2)", [added.id, added.revision]);
    expect(renamed.title).toBe("주문·예약 앱");
    await expectDbError(admin("public.admin_save_request_project($1, null, 'app', 'x', $2)", [added.id, added.revision]), /CONFLICT/);
    await expectDbError(admin("public.admin_save_request_project(null, $1, 'game', 'x', null)", [q.id]), /VALIDATION/);
    expect((await projectsOf(q.id)).length).toBe(2);
  });
});

describe("자료함·중간 결과", () => {
  it("필요 문서는 요청함으로 시작, 상태 바꾸기, 링크는 https 만", async () => {
    const q = await submit(["홈페이지 제작"]);
    const [p] = await projectsOf(q.id);
    const doc = await admin<{ id: string; revision: number; doc_status: string }>("public.admin_save_request_project_item($1, null, $2, null)", [
      p.id, { kind: "required_doc", title: "사업자등록증", client_visible: true },
    ]);
    expect(doc.doc_status).toBe("requested");
    const got = await admin<{ revision: number; doc_status: string }>("public.admin_save_request_project_item($1, $2, $3, $4)", [
      p.id, doc.id, { kind: "required_doc", title: "사업자등록증", doc_status: "received", client_visible: true }, doc.revision,
    ]);
    expect(got.doc_status).toBe("received");
    await expectDbError(admin("public.admin_save_request_project_item($1, null, $2, null)", [p.id, { kind: "image", title: "x", link_url: "http://a.test" }]), /VALIDATION: link_url/);
    await expectDbError(admin("public.admin_save_request_project_item($1, null, $2, null)", [p.id, { kind: "image", title: "x", link_url: "javascript:alert(1)" }]), /VALIDATION: link_url/);
    await admin("public.admin_save_request_project_item($1, null, $2, null)", [p.id, { kind: "image", title: "시안 1", link_url: "https://example.test/a.png" }]);
    const [after] = await projectsOf(q.id);
    expect([after.docs_total, after.docs_received, after.items_total]).toEqual([1, 1, 2]);
  });
  it("중간 결과에는 이 프로젝트 자료만 붙는다, 숨기면 목록·붙인 자료에서 빠진다", async () => {
    const q = await submit(["홈페이지 제작", "로고 제작"]);
    const [p, other] = await projectsOf(q.id);
    const it1 = await admin<{ id: string; revision: number }>("public.admin_save_request_project_item($1, null, $2, null)", [p.id, { kind: "deliverable", title: "메인 시안", client_visible: true }]);
    const itOther = await admin<{ id: string }>("public.admin_save_request_project_item($1, null, $2, null)", [other.id, { kind: "image", title: "다른 프로젝트 자료" }]);
    await expectDbError(
      admin("public.admin_save_request_project_update($1, null, $2, null)", [p.id, { stage: "in_progress", title: "x", item_ids: [itOther.id] }]),
      /이 프로젝트의 자료만/,
    );
    const up = await admin<{ id: string; revision: number }>("public.admin_save_request_project_update($1, null, $2, null)", [
      p.id, { stage: "in_progress", title: "1차 시안", body: "메인 화면 시안입니다", item_ids: [it1.id], client_visible: true },
    ]);
    await admin("public.admin_hide_request_project_record('item', $1, $2)", [it1.id, it1.revision]);
    const d = await admin<{ items: unknown[]; updates: { id: string; item_ids: string[] }[] }>("public.admin_get_request_project($1)", [p.id]);
    expect(d.items).toEqual([]);
    expect(d.updates.find((u) => u.id === up.id)?.item_ids).toEqual([]);
    await expectDbError(admin("public.admin_hide_request_project_record('item', $1, $2)", [it1.id, it1.revision + 1]), /NOT_FOUND/);
  });
});

describe("고객 조회", () => {
  it("접수번호+뒤 4자리가 맞으면 프로젝트·단계, 고객 공개 자료·기록만 보인다(전화·내용·메모 없음)", async () => {
    const q = await submit(["홈페이지 제작", "음악 제작"]);
    const [p] = await projectsOf(q.id).then((x) => x.sort((m, n) => m.title.localeCompare(n.title))); // 음악 제작
    await setStage(p, "in_progress", "내부 메모: 단가 조정");
    const pub = await admin<{ id: string }>("public.admin_save_request_project_item($1, null, $2, null)", [p.id, { kind: "deliverable", title: "데모 음원", link_url: "https://example.test/demo.mp3", client_visible: true }]);
    const priv = await admin<{ id: string }>("public.admin_save_request_project_item($1, null, $2, null)", [p.id, { kind: "other", title: "내부 견적표" }]);
    await admin("public.admin_save_request_project_update($1, null, $2, null)", [p.id, { stage: "in_progress", title: "데모 공유", item_ids: [pub.id, priv.id], client_visible: true }]);
    await admin("public.admin_save_request_project_update($1, null, $2, null)", [p.id, { stage: "in_progress", title: "내부 기록" }]);

    const r = (await lookup(q.ref, q.last4)) as { ok: boolean; projects: { title: string; stage: string; stage_dates: Json; items: { title: string }[]; updates: { title: string; item_ids: string[] }[] }[] };
    expect(r.ok).toBe(true);
    const text = JSON.stringify(r);
    for (const secret of ["010-7300", "비밀 요청 내용", "김합성", "내부 메모", "내부 견적표", "내부 기록"]) expect([secret, text.includes(secret)]).toEqual([secret, false]);
    const music = r.projects.find((x) => x.title === "음악 제작")!;
    expect(music.stage).toBe("in_progress");
    expect(Object.keys(music.stage_dates).sort()).toEqual(["in_progress", "received"]);
    expect(music.items.map((i) => i.title)).toEqual(["데모 음원"]);
    expect(music.updates.map((u) => [u.title, u.item_ids])).toEqual([["데모 공유", [pub.id]]]);
    // 로그인한 상태(관리자 등)에서 불러도 같다
    expect(((await lookup(q.ref, q.last4, "203.0.113.9", { role: adminId })) as { ok: boolean }).ok).toBe(true);
  });
  it("틀리면 이유 구분 없이 NOT_FOUND, 같은 접속자가 같은 번호로 5번 틀리면 그 접속자만 잠금(다른 접속자는 조회됨)", async () => {
    const q = await submit(["로고 제작"]);
    expect(await lookup("ND-000000-ABCDEF", q.last4, "203.0.113.20")).toEqual({ ok: false, error: "NOT_FOUND" });
    for (let i = 0; i < 5; i++) expect(await lookup(q.ref, "0000", "203.0.113.30")).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await lookup(q.ref, q.last4, "203.0.113.30")).toEqual({ ok: false, error: "RATE_LIMITED" });
    // 남이 잠금을 걸어도 진짜 고객(다른 접속자)은 조회된다(Tester QA-CLIENT-PROGRESS-P4-01 ②)
    expect(((await lookup(q.ref, q.last4, "203.0.113.31")) as { ok: boolean }).ok).toBe(true);
    // 10분이 지나면 풀린다
    await db.query("update app.progress_lookup_attempts set at = at - interval '11 minutes' where ref_code = $1", [q.ref]);
    expect(((await lookup(q.ref, q.last4, "203.0.113.30")) as { ok: boolean }).ok).toBe(true);
  });
  it("여러 접속자가 한 번호로 1시간 20번 틀리면 번호 잠금, 그 번호로 조회에 성공한 적 있는 접속자는 계속 조회됨", async () => {
    const q = await submit(["로고 제작"]);
    expect(((await lookup(q.ref, q.last4, "203.0.113.60")) as { ok: boolean }).ok).toBe(true); // 진짜 고객이 전에 본 적 있음
    for (let i = 0; i < 20; i++) expect(await lookup(q.ref, "0000", `198.51.100.${i + 1}`)).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(await lookup(q.ref, q.last4, "203.0.113.61")).toEqual({ ok: false, error: "RATE_LIMITED" }); // 처음 보는 접속자는 막힘
    expect(((await lookup(q.ref, q.last4, "203.0.113.60")) as { ok: boolean }).ok).toBe(true); // 본 적 있는 고객은 그대로
    // 1시간이 지나면 풀린다
    await db.query("update app.progress_lookup_attempts set at = at - interval '61 minutes' where ref_code = $1 and not ok", [q.ref]);
    expect(((await lookup(q.ref, q.last4, "203.0.113.61")) as { ok: boolean }).ok).toBe(true);
  });
  it("같은 접속자가 여러 접수번호로 10번 틀리면 잠금", async () => {
    const q = await submit(["로고 제작"]);
    for (let i = 0; i < 10; i++) await lookup(`ND-000000-${String(i).padStart(6, "0")}`, "1234", "203.0.113.200");
    expect(await lookup(q.ref, q.last4, "203.0.113.200")).toEqual({ ok: false, error: "RATE_LIMITED" });
  });
  it("서명이 틀리면 거절, 형식이 틀리면 INVALID", async () => {
    const q = await submit(["로고 제작"]);
    await expectDbError(lookup(q.ref, q.last4, "203.0.113.50", { badSig: true }), /BAD_SIGNATURE/);
    expect(await lookup("abc", "12", "203.0.113.51")).toEqual({ ok: false, error: "INVALID" });
  });
});

describe("파기·목록", () => {
  it("상담을 지우면 프로젝트·이력·자료·기록이 함께 지워진다", async () => {
    const q = await submit(["홈페이지 제작"]);
    const [p] = await projectsOf(q.id);
    await admin("public.admin_save_request_project_item($1, null, $2, null)", [p.id, { kind: "image", title: "a" }]);
    await admin("public.admin_save_request_project_update($1, null, $2, null)", [p.id, { stage: "received", title: "b" }]);
    await db.query("delete from public.public_inquiries where id = $1", [q.id]);
    const left = await one<{ n: number }>(
      db,
      `select (select count(*) from app.request_projects where id = $1) + (select count(*) from app.request_project_stage_log where project_id = $1)
            + (select count(*) from app.request_project_items where project_id = $1) + (select count(*) from app.request_project_updates where project_id = $1) as n`,
      [p.id],
    );
    expect(Number(left.n)).toBe(0);
  });
  it("목록은 단계별 건수와 3일 넘게 멈춘 수를 준다, 열람 기록이 남는다", async () => {
    const q = await submit(["홈페이지 제작"]);
    const [p] = await projectsOf(q.id);
    await db.query("update app.request_projects set stage_changed_at = now() - interval '4 days' where id = $1", [p.id]);
    const r = await admin<{ counts: Record<string, number>; stale: number }>("public.admin_list_request_projects('received')");
    expect(r.counts.received).toBeGreaterThan(0);
    expect(r.stale).toBeGreaterThanOrEqual(1);
    const log = await one<{ rpc: string }>(db, "select rpc from public.admin_access_log order by seq desc limit 1");
    expect(log.rpc).toBe("admin_list_request_projects");
  });
});

const ROLLBACK = join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261201", "CLIENT-PROGRESS", "rollback_20261201004000.sql");
const hasRollback = (() => { try { readFileSync(ROLLBACK); return true; } catch { return false; } })();
// 되돌림 SQL 은 이 PC 의 Plan 폴더에만 있다(CI 에는 없어 건너뜀)
describe.skipIf(!hasRollback)("되돌림", () => {
  it("rollback 파일을 적용하면 새 표·함수·트리거가 사라지고 접수는 그대로 된다", async () => {
    // P5(파일) 표가 자료 표에 걸려 있으므로 P5 되돌림을 먼저(저장소 파일은 서버가 먼저 지운다고 보고 비운다)
    // 007000(파일 보안 수정) → 006000(관리자 화면 보강) → 005000(파일) 순으로 먼저 되돌린다
    // 20261211002000(고객 계정) → 20261211001000(고객 의견) → 20261210003000(공개 사례)이 의뢰 진행 표를 참조하므로 가장 먼저 되돌린다(파일이 없는 PC 에서는 건너뜀)
    for (const [dir, file] of [["FLOW-D-IMPL-01", "rollback_20261211002000.sql"], ["FLOW-C-IMPL-01", "rollback_20261211001000.sql"], ["FLOW-B-IMPL-01", "rollback_20261210003000.sql"]]) {
      try {
        await db.exec(readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "..", "Plan", "Claude-Backend-20261210", dir!, file!), "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
    }
    await db.exec(readFileSync(ROLLBACK.replace("rollback_20261201004000", "rollback_20261201007000"), "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    await db.exec(readFileSync(ROLLBACK.replace("rollback_20261201004000", "rollback_20261201006000"), "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    await db.exec("delete from storage.objects where bucket_id = 'client-progress'");
    await db.exec(readFileSync(ROLLBACK.replace("rollback_20261201004000", "rollback_20261201005000"), "utf8").replace(/^delete from supabase_migrations.*$/m, ""));
    const sql = readFileSync(ROLLBACK, "utf8").replace(/^delete from supabase_migrations.*$/m, "");
    await db.exec(sql);
    const r = await one<{ t: string | null; f: string | null }>(db, "select to_regclass('app.request_projects')::text as t, to_regprocedure('public.public_lookup_progress(text, text, text, bigint, uuid, text)')::text as f");
    expect(r).toEqual({ t: null, f: null });
    const q = await submit(["홈페이지 제작"]);
    expect(q.ref).toMatch(/^ND-/);
  });
});
