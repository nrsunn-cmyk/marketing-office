import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ARCHIVED-CLIENT-GUARD-01(AUDIT-07 C1 서버 쪽): 보관한 고객에는 새 고객 프로젝트·회사 프로필을 저장하지 않는다.
 * - 고객 확인은 본인 업무실 조건으로 읽는다. 보관이면 INVALID_TRANSITION(AGY 문구), 없으면 NOT_FOUND
 * - 거절할 때는 insert 를 부르지 않는다. 자체 프로젝트(internal_brand·personal)는 고객 확인을 하지 않는다
 */
const C = "22222222-2222-4222-8222-222222222222";
const fake = {
  client: { archived_at: null } as { archived_at: string | null } | null,
  inserts: [] as Array<[string, unknown]>,
  clientFilters: [] as Array<[string, unknown]>,
  clientReads: 0,
};

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ requireWorkspace: async () => ({ workspace: { id: "ws-1" } }) }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => {
          if (table === "clients") fake.clientFilters.push([c, v]);
          return q;
        },
        is: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => {
          if (table === "clients") {
            fake.clientReads += 1;
            return { data: fake.client, error: null };
          }
          return { data: null, error: null };
        },
        single: async () => ({ data: { id: "p-new" }, error: null }),
        insert: (row: unknown) => {
          fake.inserts.push([table, row]);
          const r = { error: null, select: () => ({ single: async () => ({ data: { id: "p-new" }, error: null }) }) };
          return Object.assign(Promise.resolve(r), r);
        },
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res),
      };
      return q;
    },
  }),
}));

const { addProfileVersion, ARCHIVED_CLIENT_MESSAGE } = await import("@/features/clients/server");
const { createProjectRecord } = await import("@/features/projects/server");

const profile = { products: "빵", audience: null, strengths: [], brandRules: null, channelUrls: [] };
const project = { kind: "client" as const, clientId: C, title: "새 로고", budgetWon: null, dueAt: null };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(fake, { client: { archived_at: null }, inserts: [], clientFilters: [], clientReads: 0 });
});

describe("보관 고객 서버 차단", () => {
  it("문구는 AGY 확정본", () => {
    expect(ARCHIVED_CLIENT_MESSAGE).toBe("보관된 고객입니다. 새 프로젝트나 회사 프로필을 추가하려면 먼저 고객 보관을 해제해 주세요.");
  });

  it("보관 고객: 프로필 저장 거절, insert 없음, 본인 업무실 조건으로 읽음", async () => {
    fake.client = { archived_at: "2026-11-28T00:00:00Z" };
    expect(await addProfileVersion(C, profile)).toEqual({ ok: false, code: "INVALID_TRANSITION", message: ARCHIVED_CLIENT_MESSAGE });
    expect(fake.inserts).toEqual([]);
    expect(fake.clientFilters).toEqual([
      ["workspace_id", "ws-1"],
      ["id", C],
    ]);
  });

  it("보관 고객: 고객 프로젝트 만들기 거절, insert 없음", async () => {
    fake.client = { archived_at: "2026-11-28T00:00:00Z" };
    expect(await createProjectRecord(project)).toEqual({ ok: false, code: "INVALID_TRANSITION", message: ARCHIVED_CLIENT_MESSAGE });
    expect(fake.inserts).toEqual([]);
  });

  it("없는(남의 업무실) 고객: NOT_FOUND, insert 없음", async () => {
    fake.client = null;
    expect(await addProfileVersion(C, profile)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await createProjectRecord(project)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(fake.inserts).toEqual([]);
  });

  it("진행 중 고객: 그대로 저장한다", async () => {
    expect(await addProfileVersion(C, profile)).toEqual({ ok: true, data: { version: 1 } });
    expect(await createProjectRecord(project)).toEqual({ ok: true, data: { id: "p-new" } });
    expect(fake.inserts.map(([t]) => t)).toEqual(["company_profile_versions", "projects"]);
  });

  it("자체 프로젝트는 고객을 읽지 않고 만든다", async () => {
    fake.client = { archived_at: "2026-11-28T00:00:00Z" };
    expect(await createProjectRecord({ kind: "personal", clientId: null, title: "건강 채널", budgetWon: null, dueAt: null })).toEqual({ ok: true, data: { id: "p-new" } });
    expect(fake.clientReads).toBe(0);
  });
});
