// CLIENT-PROGRESS-01: 고객 조회 서버 함수(lookupProgress)를 실제 DB(PGlite)에 붙여, 서명 형식·결과 변환·잠금 안내가 맞는지
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asUser, createDb, one, seedOwner, type Db } from "./harness";

const st = vi.hoisted(() => ({ db: null as unknown as import("./harness").Db, serviceOn: false, signed: [] as string[] }));
// 서버 전용 저장소 연결(C05 예외 후보): 켜짐/꺼짐을 시험이 정한다. 켜지면 받은 경로로 링크를 만든다
vi.mock("@/server/supabase/service-storage", () => ({
  serviceSignedUrlMaker: async () =>
    st.serviceOn
      ? async (bucket: string, path: string) => {
          st.signed.push(path);
          return `https://storage.test/sign/${bucket}/${path}?token=t`;
        }
      : null,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/server/supabase/server", () => ({
  // 고객 화면은 로그인 없이 부른다 → 익명 역할로 RPC 를 실제 DB 에서 실행
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      const keys = Object.keys(args);
      try {
        const r = await asUser(st.db, null, (tx) => tx.query<{ r: unknown }>(`select public.${fn}(${keys.map((k) => `${k} => $${keys.indexOf(k) + 1}`).join(", ")}) as r`, keys.map((k) => args[k])));
        return { data: r.rows[0]?.r ?? null, error: null };
      } catch (e) {
        return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
      }
    },
    // 서명 링크: 실제 저장소처럼, 부른 역할(익명)이 그 객체를 읽을 수 있을 때만(읽기 정책 통과) 만든다
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: async (path: string) => {
          const r = await asUser(st.db, null, (tx) => tx.query("select 1 from storage.objects where bucket_id = $1 and name = $2", [bucket, path]));
          return r.rows.length ? { data: { signedUrl: `https://storage.test/sign/${bucket}/${path}?token=t` }, error: null } : { data: null, error: { message: "Object not found" } };
        },
      }),
    },
  }),
}));
const { lookupProgress, normalizeLookupInput, progressFileLink } = await import("@/features/client-progress/server");
const { PUBLIC_INQUIRY_CONSENT_VERSION } = await import("@/features/public-inquiries/contract");
const { clientHashOf, signPublicInquiry } = await import("@/features/public-inquiries/server");

let db: Db;
let key: string;
let adminId: string;
let errSpy: ReturnType<typeof vi.spyOn>;
let ipSeq = 0;

async function submit(phone: string) {
  const payload = JSON.stringify({
    company_name: "조회 합성 상회", contact_name: "이합성", phone, services: ["앱 개발", "로고 제작"], other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  // 같은 접속자는 10분에 3번까지만 접수된다(기존 규칙) → 신청마다 다른 합성 IP
  const client = clientHashOf(key, `198.18.9.${++ipSeq}`);
  const at = Date.now();
  const nonce = randomUUID();
  return asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, client, at, nonce, signPublicInquiry(key, at, nonce, client, payload)])).then((r) => r.ref_code);
}

beforeAll(async () => {
  db = await createDb();
  st.db = db;
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  adminId = (await seedOwner(db, "lk-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);
beforeEach(() => {
  process.env.PUBLIC_INQUIRY_SIGNING_KEY = key;
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  delete process.env.PUBLIC_INQUIRY_SIGNING_KEY;
  errSpy.mockRestore();
});

describe("입력 다듬기", () => {
  it("소문자·공백 접수번호, 하이픈 섞인 뒤 4자리도 받는다", () => {
    expect(normalizeLookupInput(" nd-261201-abc123 ", "12-34")).toEqual({ refCode: "ND-261201-ABC123", last4: "1234" });
    expect(normalizeLookupInput("ND-1-2", "1234")).toBeNull();
    expect(normalizeLookupInput("ND-261201-ABC123", "123")).toBeNull();
  });
});

describe("실제 DB 조회", () => {
  it("맞으면 프로젝트 2개(앱·로고)와 단계, 고객 공개 자료만", async () => {
    const ref = await submit("010-5555-4321");
    const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [ref]);
    const pj = await asUser(db, adminId, (tx) => one<{ r: { items: Array<{ id: string; title: string }> } }>(tx, "select public.admin_list_request_projects(null, null, $1) as r", [id]));
    const app = pj.r.items.find((p) => p.title === "앱 개발")!;
    await asUser(db, adminId, (tx) => tx.query("select public.admin_save_request_project_item($1, null, $2, null)", [app.id, { kind: "required_doc", title: "앱 아이콘 원본", client_visible: true }]));
    await asUser(db, adminId, (tx) => tx.query("select public.admin_save_request_project_item($1, null, $2, null)", [app.id, { kind: "other", title: "내부 견적" }]));

    const r = await lookupProgress(ref.toLowerCase(), "4321", { ip: "203.0.113.70" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.companyName).toBe("조회 합성 상회");
    // 순서는 신청서 서비스 기준 순서(저장된 순서)를 따른다
    expect(r.projects.map((p) => [p.kind, p.title, p.stage]).sort()).toEqual([
      ["app", "앱 개발", "received"],
      ["image", "로고 제작", "received"],
    ]);
    const appP = r.projects.find((p) => p.kind === "app")!;
    expect(appP.items.map((i) => [i.title, i.docStatus])).toEqual([["앱 아이콘 원본", "requested"]]);
    expect(Object.keys(appP.stageDates)).toEqual(["received"]);
    expect(r.projects.find((p) => p.kind === "image")!.items).toEqual([]);
  });
  it("틀리면 안내 문구, 같은 접속자가 5번 틀리면 잠금 안내", async () => {
    const ref = await submit("010-5555-9876");
    for (let i = 0; i < 5; i++) expect(await lookupProgress(ref, "0000", { ip: "203.0.113.80" })).toMatchObject({ ok: false, reason: "not_found" });
    expect(await lookupProgress(ref, "9876", { ip: "203.0.113.80" })).toMatchObject({ ok: false, reason: "rate_limited", message: expect.stringContaining("10분") });
    expect(await lookupProgress(ref, "9876", { ip: "203.0.113.90" })).toMatchObject({ ok: true });
  });
  it("형식이 틀리면 DB 를 부르지 않고 invalid, 키가 없으면 unavailable, 다른 키로 서명하면 unavailable(서명 거절)", async () => {
    expect(await lookupProgress("abc", "1", { ip: "203.0.113.91" })).toMatchObject({ ok: false, reason: "invalid" });
    delete process.env.PUBLIC_INQUIRY_SIGNING_KEY;
    expect(await lookupProgress("ND-261201-ABC123", "1234", { ip: "203.0.113.91" })).toMatchObject({ ok: false, reason: "unavailable" });
    process.env.PUBLIC_INQUIRY_SIGNING_KEY = "다른키";
    expect(await lookupProgress("ND-261201-ABC123", "1234", { ip: "203.0.113.91" })).toMatchObject({ ok: false, reason: "unavailable" });
    // 서버 기록에는 오류 머리만(입력값 없음)
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("ND-261201-ABC123");
  });
});

describe("고객 파일 받기(실제 DB·저장소 정책)", () => {
  let phoneSeq = 0;
  async function setup() {
    // 같은 번호는 하루 3번까지만 접수된다(기존 규칙). 뒤 4자리는 같게, 앞자리만 바꾼다
    const ref = await submit(`010-${5600 + ++phoneSeq}-7777`);
    const { id } = await one<{ id: string }>(db, "select id from public.public_inquiries where ref_code = $1", [ref]);
    const pj = await asUser(db, adminId, (tx) => one<{ r: { items: Array<{ id: string; title: string }> } }>(tx, "select public.admin_list_request_projects(null, null, $1) as r", [id]));
    const pid = pj.r.items[0]!.id;
    const attach = async (visible: boolean, name: string) => {
      const it = await asUser(db, adminId, (tx) => one<{ r: { id: string; revision: number } }>(tx, "select public.admin_save_request_project_item($1, null, $2, null) as r", [pid, { kind: "deliverable", title: name, client_visible: visible }])).then((x) => x.r);
      const b = await asUser(db, adminId, (tx) => one<{ r: { upload_id: string; storage_key: string } }>(tx, "select public.admin_begin_project_item_upload($1, $2, 'application/pdf', 10) as r", [it.id, name])).then((x) => x.r);
      await asUser(db, adminId, (tx) => tx.query("insert into storage.objects (bucket_id, name, metadata) values ('client-progress', $1, $2)", [b.storage_key, { size: 10, mimetype: "application/pdf" }]));
      await asUser(db, adminId, (tx) => tx.query("select public.admin_finish_project_item_upload($1, null, $2)", [b.upload_id, it.revision]));
      return { itemId: it.id, key: b.storage_key };
    };
    return { ref, pub: await attach(true, "견적서 최종.pdf"), priv: await attach(false, "내부 단가.pdf") };
  }
  it("기본(꺼짐): 고객 파일 받기는 사용할 수 없음, DB 확인도 부르지 않는다", async () => {
    const { ref, pub } = await setup();
    st.serviceOn = false;
    const before = (await one<{ n: number }>(db, "select count(*)::int as n from app.progress_lookup_attempts")).n;
    expect(await lookupProgressLinkSafe(ref, pub.itemId)).toMatchObject({ ok: false, reason: "unavailable" });
    expect((await one<{ n: number }>(db, "select count(*)::int as n from app.progress_lookup_attempts")).n).toBe(before);
  });
  it("켜짐: 고객 공개 파일은 서버 전용 연결로만 5분 링크(한글 이름 그대로 내려받기)", async () => {
    const { ref, pub } = await setup();
    st.serviceOn = true;
    st.signed.length = 0;
    const r = await lookupProgressLinkSafe(ref, pub.itemId);
    expect(r).toMatchObject({ ok: true, fileName: "견적서 최종.pdf", expiresIn: 300 });
    if (r.ok) {
      expect(r.url).toContain(pub.key);
      expect(new URL(r.url).searchParams.get("download")).toBe("견적서 최종.pdf");
    }
    // 조회 결과에도 파일 표시(hasFile·fileName)만 있고 저장 경로는 없다
    const look = await lookupProgress(ref, "7777", { ip: "203.0.113.160" });
    expect(JSON.stringify(look)).not.toContain(pub.key);
  });
  it("켜짐이어도 비공개 파일·다른 신청·틀린 번호는 링크가 안 나오고, 서버 전용 연결로 서명하지 않는다", async () => {
    const { ref, priv } = await setup();
    st.serviceOn = true;
    st.signed.length = 0;
    const other = await setup();
    expect(await lookupProgressLinkSafe(ref, priv.itemId)).toMatchObject({ ok: false, reason: "not_found" });
    expect(await lookupProgressLinkSafe(ref, other.pub.itemId)).toMatchObject({ ok: false, reason: "not_found" });
    expect(await progressFileLink(ref, "0000", other.pub.itemId, { ip: "203.0.113.170" })).toMatchObject({ ok: false, reason: "not_found" });
    expect(await progressFileLink(ref, "7777", "not-a-uuid", { ip: "203.0.113.170" })).toMatchObject({ ok: false, reason: "invalid" });
    expect(st.signed).toEqual([]);
  });
});

function lookupProgressLinkSafe(ref: string, itemId: string) {
  return progressFileLink(ref, "7777", itemId, { ip: "203.0.113.165" });
}
