import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PROJECT-EDIT-BACKEND-01(AUDIT-06 D1): updateProjectDetails 서버 함수와 updateProjectDetailsAction.
 * - UPDATE 에 업무실·id·revision 조건과 보관 제외 조건을 건다. 고치는 칸은 제목·예산·납기 셋뿐이다
 * - 0행이면 다시 읽어 없음 / 보관 / 먼저 수정됨을 구분한다. DB 오류 원문은 화면에 나가지 않는다
 * - action: 입력 검사(만들기와 같은 규칙) → 저장 → refresh → "프로젝트 정보를 저장했습니다."
 */
const P = "33333333-3333-4333-8333-333333333331";
const fake = {
  updated: [] as Array<Record<string, unknown>>,
  filters: [] as Array<[string, unknown]>,
  updateRows: [{ id: P, revision: 4 }] as Array<{ id: string; revision: number }>,
  updateError: null as { code: string; message: string } | null,
  reread: { id: P, title: "옛 제목", kind: "client", status: "active", due_at: null, client_id: "c", clients: { name: "고객" }, budget_won: null, revision: 5 } as Record<
    string,
    unknown
  > | null,
};

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ requireWorkspace: async () => ({ workspace: { id: "ws-1" } }) }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: (table: string) => {
      let mode = "select";
      const q = {
        update: (v: Record<string, unknown>) => {
          mode = "update";
          fake.updated.push(v);
          return q;
        },
        select: () => q,
        eq: (c: string, v: unknown) => {
          if (mode === "update") fake.filters.push([c, v]);
          return q;
        },
        neq: (c: string, v: unknown) => {
          if (mode === "update") fake.filters.push([`${c}!=`, v]);
          return q;
        },
        order: () => q,
        limit: () => q,
        maybeSingle: async () => (table === "projects" ? { data: fake.reread, error: null } : { data: null, error: null }),
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve(fake.updateError ? { data: null, error: fake.updateError } : { data: fake.updateRows, error: null }).then(res),
      };
      return q;
    },
  }),
}));
const m = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: () => m.refresh() }));

const { updateProjectDetails } = await import("@/features/projects/server");
const { updateProjectDetailsAction } = await import("@/features/projects/actions");

const input = { title: "새 제목", budgetWon: 1_000_000, dueAt: "2026-12-31" };
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(fake, {
    updated: [],
    filters: [],
    updateRows: [{ id: P, revision: 4 }],
    updateError: null,
    reread: { id: P, title: "옛 제목", kind: "client", status: "active", due_at: null, client_id: "c", clients: { name: "고객" }, budget_won: null, revision: 5 },
  });
});

describe("updateProjectDetails", () => {
  it("성공: 세 칸만 고치고, 업무실·id·revision·보관 제외 조건을 건다. 새 revision 을 돌려준다", async () => {
    expect(await updateProjectDetails(P, 3, input)).toEqual({ ok: true, data: { revision: 4 } });
    expect(fake.updated).toEqual([{ title: "새 제목", budget_won: 1_000_000, due_at: "2026-12-31" }]);
    expect(fake.filters).toEqual([
      ["workspace_id", "ws-1"],
      ["id", P],
      ["revision", 3],
      ["status!=", "archived"],
    ]);
  });

  it("0행 + 다시 읽으니 있음·보관 아님 → CONFLICT", async () => {
    fake.updateRows = [];
    expect(await updateProjectDetails(P, 3, input)).toMatchObject({ ok: false, code: "CONFLICT" });
  });

  it("0행 + 보관 → 보관 안내, 0행 + 없음 → NOT_FOUND", async () => {
    fake.updateRows = [];
    fake.reread = { ...fake.reread!, status: "archived" };
    expect(await updateProjectDetails(P, 3, input)).toMatchObject({ ok: false, code: "INVALID_TRANSITION", message: expect.stringContaining("보관된 프로젝트") });
    fake.reread = null;
    expect(await updateProjectDetails(P, 3, input)).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("DB 오류는 화면용 문구로 바꾸고 원문을 내보내지 않는다", async () => {
    fake.updateError = { code: "23514", message: "new row violates check constraint projects_title_check 비밀 원문" };
    const r = await updateProjectDetails(P, 3, input);
    expect(r).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(JSON.stringify(r)).not.toContain("비밀 원문");
  });
});

const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, x] of Object.entries({ id: P, revision: "3", title: "새 제목", budget: "1,000,000원", dueAt: "2026-12-31", ...v })) fd.set(k, x);
  return fd;
};

describe("updateProjectDetailsAction", () => {
  it("성공: 금액을 읽어 저장하고 refresh, 확정 문구", async () => {
    expect(await updateProjectDetailsAction({}, form({}))).toEqual({ ok: true, message: "프로젝트 정보를 저장했습니다." });
    expect(fake.updated).toEqual([{ title: "새 제목", budget_won: 1_000_000, due_at: "2026-12-31" }]);
    expect(m.refresh).toHaveBeenCalledTimes(1);
  });

  it("빈 예산·납기는 null 로 지운다", async () => {
    await updateProjectDetailsAction({}, form({ budget: "", dueAt: "" }));
    expect(fake.updated).toEqual([{ title: "새 제목", budget_won: null, due_at: null }]);
  });

  it("입력 오류는 저장하지 않는다: 빈 제목·201자 제목·잘못된 예산·잘못된 날짜·잘못된 id/revision", async () => {
    expect(await updateProjectDetailsAction({}, form({ title: "  " }))).toMatchObject({ errors: { title: expect.any(String) } });
    expect(await updateProjectDetailsAction({}, form({ title: "가".repeat(201) }))).toMatchObject({ errors: { title: expect.any(String) } });
    expect(await updateProjectDetailsAction({}, form({ budget: "-5" }))).toEqual({ errors: { budgetWon: "예산은 원 단위 숫자로 입력해 주세요." } });
    expect(await updateProjectDetailsAction({}, form({ dueAt: "12/31" }))).toMatchObject({ errors: { dueAt: expect.any(String) } });
    expect(await updateProjectDetailsAction({}, form({ id: "x" }))).toEqual({ message: "잘못된 요청입니다." });
    expect(await updateProjectDetailsAction({}, form({ revision: "0" }))).toEqual({ message: "잘못된 요청입니다." });
    expect(fake.updated).toHaveLength(0);
    expect(m.refresh).not.toHaveBeenCalled();
  });

  it("저장 실패는 문구만 돌려주고 refresh 하지 않는다", async () => {
    fake.updateRows = [];
    expect(await updateProjectDetailsAction({}, form({}))).toEqual({ message: expect.stringContaining("먼저 수정") });
    expect(m.refresh).not.toHaveBeenCalled();
  });
});
