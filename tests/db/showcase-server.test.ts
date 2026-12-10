// FLOW-B-IMPL-01: 공개 사례 서버 함수를 실제 DB(PGlite)에 붙여, 앱 서명이 DB 와 맞는지·결과 변환·저장소 지우기가 맞는지
import { randomUUID } from "node:crypto";
import { beforeAll, expect, it, vi } from "vitest";
import { asUser, createDb, one, seedOwner, type Db } from "./harness";

const st = vi.hoisted(() => ({ db: null as unknown as import("./harness").Db, uid: null as string | null, ip: "198.18.50.1", removed: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": st.ip }) }));
const client = () => ({
  rpc: async (fn: string, args: Record<string, unknown>) => {
    const keys = Object.keys(args);
    try {
      const r = await asUser(st.db, st.uid, (tx) =>
        tx.query<{ r: unknown }>(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, keys.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k]))),
      );
      return { data: r.rows[0]?.r ?? null, error: null };
    } catch (e) {
      return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
    }
  },
  storage: { from: () => ({ remove: async (keys: string[]) => (st.removed.push(...keys), { error: null }) }) },
});
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => client(), createSupabaseAnonClient: async () => client() }));

const sv = await import("@/features/showcase/server");
const { PUBLIC_INQUIRY_CONSENT_VERSION } = await import("@/features/public-inquiries/contract");
const { clientHashOf, signPublicInquiry } = await import("@/features/public-inquiries/server");

let db: Db;
let key: string;
let adminId: string;
const FULL = { show_client_name: true, show_logo: true, show_images: true, show_industry: true, show_live_url: true };

beforeAll(async () => {
  db = await createDb();
  st.db = db;
  key = (await one<{ v: string }>(db, "select value as v from app.server_secrets where name = 'public_inquiry_signing'")).v;
  process.env.PUBLIC_INQUIRY_SIGNING_KEY = key;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test/";
  adminId = (await seedOwner(db, "sv-admin@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

it("관리자 저장 → 동의 요청 → 고객이 서버 함수로 보고 동의 → 공개 → 익명 목록 → 고객 철회 → 관리자 목록이 고아 사진 정리", async () => {
  const payload = JSON.stringify({
    company_name: "서버 합성 상회", contact_name: "최합성", phone: "010-7400-1234", services: ["로고 제작"], other_service: "",
    message: "내용", reference_url: "", desired_timeline: "", budget_range: "", privacy_consent: true, consent_version: PUBLIC_INQUIRY_CONSENT_VERSION,
  });
  const ch = clientHashOf(key, "198.18.51.1");
  const at = Date.now();
  const nonce = randomUUID();
  const { ref_code } = await asUser(db, null, (tx) => one<{ ref_code: string }>(tx, "select * from public.submit_public_inquiry($1, $2, $3, $4, $5)", [payload, ch, at, nonce, signPublicInquiry(key, at, nonce, ch, payload)]));
  const { pid } = await one<{ pid: string }>(db, "select p.id as pid from app.request_projects p join public.public_inquiries i on i.id = p.inquiry_id where i.ref_code = $1", [ref_code]);

  st.uid = adminId;
  const c0 = await sv.adminSaveCase(null, null, { slug: "server-logo", projectId: pid, category: "logo", title: "로고 사례", tagline: "한 줄", summary: "요약" });
  if (!c0.ok) throw new Error(c0.message);
  const cover = `${c0.data.id}/coverimg01.webp`;
  await asUser(db, adminId, (tx) => tx.query("insert into storage.objects (bucket_id, name) values ('public-cases', $1)", [cover]));
  const c1 = await sv.adminSaveCase(c0.data.id, c0.data.revision, { slug: "server-logo", projectId: pid, category: "logo", title: "로고 사례", tagline: "한 줄", summary: "요약", coverKey: cover, coverAlt: "로고 시안" });
  if (!c1.ok) throw new Error(c1.message);
  expect(c1.data).toMatchObject({ coverKey: cover, coverUrl: `https://db.example.test/storage/v1/object/public/public-cases/${c0.data.id}/coverimg01.webp`, status: "draft" });
  expect(await sv.adminPublishCase(c1.data.id, c1.data.revision)).toMatchObject({ ok: false, code: "VALIDATION", message: expect.stringContaining("고객 동의가 없습니다") });
  const rq = await sv.adminRequestConsent(c1.data.id, FULL);
  expect(rq.ok).toBe(true);

  st.uid = null;
  const seen = await sv.caseRequestsFromRequest(ref_code, "1234");
  if (!seen.ok) throw new Error(seen.message);
  expect(seen.requests).toHaveLength(1);
  expect(seen.requests[0]!.preview).toMatchObject({ slug: "server-logo", coverAlt: "로고 시안" });
  expect(await sv.consentCaseFromRequest(ref_code, "1234", seen.requests[0]!.id, { ...FULL, show_live_url: false }, seen.textVersion)).toEqual({ ok: true });
  expect(await sv.consentCaseFromRequest(ref_code, "1234", seen.requests[0]!.id, FULL, seen.textVersion)).toMatchObject({ ok: false, reason: "expired" });
  expect(await sv.consentCaseFromRequest(ref_code, "1234", "nope", FULL, seen.textVersion)).toMatchObject({ ok: false, reason: "invalid" });

  st.uid = adminId;
  expect(await sv.adminPublishCase(c1.data.id, c1.data.revision)).toMatchObject({ ok: true, data: { status: "published" } });
  st.uid = null;
  const list = await sv.listPublicCases();
  expect(list).toMatchObject({ ok: true, data: [{ slug: "server-logo", category: "logo", coverAlt: "로고 시안" }] });
  expect(await sv.getPublicCase("server-logo")).toMatchObject({ ok: true, data: { title: "로고 사례" } });
  expect(await sv.getPublicCase("없는-주소")).toEqual({ ok: true, data: null });

  const mine = await sv.caseRequestsFromRequest(ref_code, "1234");
  if (!mine.ok) throw new Error(mine.message);
  expect(await sv.withdrawCaseConsentFromRequest(ref_code, "1234", mine.consents[0]!.id)).toEqual({ ok: true });
  expect(await sv.getPublicCase("server-logo")).toEqual({ ok: true, data: null });

  await db.query("update storage.objects set created_at = now() - interval '2 hours' where bucket_id = 'public-cases'");
  st.uid = adminId;
  st.removed = [];
  const al = await sv.adminListCases();
  expect(al).toMatchObject({ ok: true, data: [{ slug: "server-logo", status: "withdrawn", coverKey: null }] });
  expect(st.removed).toEqual([cover]);
});

it("관리자가 아니면 NOT_FOUND, 서명 키가 없으면 고객 함수는 unavailable", async () => {
  st.uid = (await seedOwner(db, "sv-owner@example.test")).userId;
  expect(await sv.adminListCases()).toMatchObject({ ok: false, code: "NOT_FOUND" });
  const saved = process.env.PUBLIC_INQUIRY_SIGNING_KEY;
  process.env.PUBLIC_INQUIRY_SIGNING_KEY = "";
  expect(await sv.caseRequestsFromRequest("ND-261210-ABCDEF", "1234")).toMatchObject({ ok: false, reason: "unavailable" });
  process.env.PUBLIC_INQUIRY_SIGNING_KEY = saved;
});
