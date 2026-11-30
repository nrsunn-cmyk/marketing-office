import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CLIENT-SEARCH-INDUSTRY-01(AUDIT-07 C3): 고객 검색은 고객명 또는 업종으로 찾는다.
 * - or() 문자열을 쓰지 않는다(검색어의 쉼표·괄호·따옴표가 필터 문법으로 해석되지 않게). 부르면 시험이 실패한다
 * - 모든 조회에 본인 업무실 조건, 보관 고객은 includeArchived 일 때만
 * - 결과 순서는 DB 정렬(name), 이름·업종 둘 다 맞는 고객은 한 번만
 * - 검색은 search_clients RPC 한 번(id 목록을 주소에 싣지 않는다, QA-CLIENT-SEARCH-01 D1). 가짜 RPC 는 DB 함수와 같은 조건
 */
type Row = { id: string; workspace_id: string; name: string; industry: string | null; archived_at: string | null; updated_at: string };
const rows: Row[] = [
  { id: "c1", workspace_id: "ws-1", name: "다온 베이커리", industry: "제과", archived_at: null, updated_at: "t" },
  { id: "c2", workspace_id: "ws-1", name: "가람 세무회계", industry: "세무", archived_at: null, updated_at: "t" },
  { id: "c3", workspace_id: "ws-1", name: "나래 제과점", industry: "제과", archived_at: null, updated_at: "t" },
  { id: "c4", workspace_id: "ws-1", name: "보관 제과", industry: "제과", archived_at: "2026-11-01", updated_at: "t" },
  { id: "c5", workspace_id: "ws-2", name: "남의 제과", industry: "제과", archived_at: null, updated_at: "t" },
  { id: "c6", workspace_id: "ws-1", name: "괄호(주),쉼표", industry: 'a,b)"x"', archived_at: null, updated_at: "t" },
  { id: "c7", workspace_id: "ws-1", name: "업종 없음", industry: null, archived_at: null, updated_at: "t" },
];
const log = { queries: [] as Array<Array<[string, unknown]>>, rpcs: [] as Array<[string, Record<string, unknown>]> };

/** LIKE 패턴(%·_·\ 이스케이프)을 정규식으로 */
const likeToRe = (p: string) => {
  let s = "";
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === "\\") s += p[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (ch === "%") s += ".*";
    else if (ch === "_") s += ".";
    else s += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${s}$`, "i");
};

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ requireWorkspace: async () => ({ workspace: { id: "ws-1" } }) }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      log.rpcs.push([fn, args]);
      expect(fn).toBe("search_clients");
      const re = likeToRe(args.p_pattern as string);
      const out = rows
        .filter((r) => r.workspace_id === args.p_workspace && (args.p_include_archived === true || r.archived_at === null) && (re.test(r.name) || (r.industry !== null && re.test(r.industry))))
        .sort((a, b) => a.name.localeCompare(b.name, "ko"))
        .map(({ id, name, industry, archived_at, updated_at }) => ({ id, name, industry, archived_at, updated_at }));
      return { data: out, error: null };
    },
    from: (table: string) => {
      expect(table).toBe("clients");
      const f: Array<[string, unknown]> = [];
      log.queries.push(f);
      let cols = "";
      const run = () => {
        let out = rows.filter((r) =>
          f.every(([op, v]) => {
            const [kind, col] = op.split(":") as [string, keyof Row];
            if (kind === "eq") return r[col] === v;
            if (kind === "is") return r[col] === v;
            if (kind === "ilike") return r[col] !== null && likeToRe(v as string).test(String(r[col]));
            if (kind === "in") return (v as string[]).includes(r[col] as string);
            return true;
          }),
        );
        if (f.some(([op]) => op === "order:name")) out = [...out].sort((a, b) => a.name.localeCompare(b.name, "ko"));
        const keep = cols.split(",").map((c) => c.trim()) as Array<keyof Row>;
        return { data: out.map((r) => Object.fromEntries(keep.map((k) => [k, r[k]]))), error: null };
      };
      const q = {
        select: (c: string) => ((cols = c), q),
        eq: (c: string, v: unknown) => (f.push([`eq:${c}`, v]), q),
        is: (c: string, v: unknown) => (f.push([`is:${c}`, v]), q),
        ilike: (c: string, v: unknown) => (f.push([`ilike:${c}`, v]), q),
        in: (c: string, v: unknown) => (f.push([`in:${c}`, v]), q),
        order: (c: string) => (f.push([`order:${c}`, true]), q),
        or: () => {
          throw new Error("or() 를 쓰면 안 됩니다");
        },
        then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res),
      };
      return q;
    },
  }),
}));

const { listClients } = await import("@/features/clients/server");
const ids = (list: Array<{ id: string }>) => list.map((c) => c.id);

beforeEach(() => {
  log.queries = [];
  log.rpcs = [];
});

describe("listClients 검색(고객명 또는 업종)", () => {
  it("검색어 없음: 한 번 조회, 보관 제외, 이름순", async () => {
    expect(ids(await listClients())).toEqual(["c2", "c3", "c1", "c6", "c7"].sort((a, b) =>
      rows.find((r) => r.id === a)!.name.localeCompare(rows.find((r) => r.id === b)!.name, "ko"),
    ));
    expect(log.queries).toHaveLength(1);
  });

  it("업종으로 찾는다: 「제과」는 이름에 없는 다온 베이커리도 찾고, 이름·업종 둘 다 맞는 나래 제과점은 한 번만", async () => {
    const r = await listClients({ q: "제과" });
    expect(ids(r).sort()).toEqual(["c1", "c3"]);
    expect(new Set(ids(r)).size).toBe(r.length);
  });

  it("고객명으로도 그대로 찾는다, 결과는 이름순", async () => {
    expect(ids(await listClients({ q: "세무" }))).toEqual(["c2"]);
    const r = await listClients({ q: "a" });
    expect(ids(r)).toEqual(["c6"]);
  });

  it("검색은 RPC 한 번: 본인 업무실·이스케이프한 패턴, 보관은 includeArchived 일 때만, 표 직접 조회 없음", async () => {
    await listClients({ q: "제과" });
    expect(log.rpcs).toEqual([["search_clients", { p_workspace: "ws-1", p_pattern: "%제과%", p_include_archived: false }]]);
    expect(log.queries).toHaveLength(0);
    expect(ids(await listClients({ q: "제과", includeArchived: true })).sort()).toEqual(["c1", "c3", "c4"]);
  });

  it("특수문자: 쉼표·괄호·따옴표·PostgREST 문법 같은 글자도 글자 그대로 찾고, or() 는 부르지 않는다", async () => {
    expect(ids(await listClients({ q: "(주),쉼" }))).toEqual(["c6"]);
    expect(ids(await listClients({ q: 'b)"x"' }))).toEqual(["c6"]);
    expect(await listClients({ q: "x,name.ilike.%" })).toEqual([]);
    expect(await listClients({ q: ")or(workspace_id.eq.ws-2" })).toEqual([]);
    // LIKE 특수문자 %·_ 는 이스케이프되어 글자 그대로
    expect(await listClients({ q: "%" })).toEqual([]);
    expect(await listClients({ q: "_" })).toEqual([]);
  });

  it("맞는 고객이 없으면 빈 목록, 조회는 RPC 한 번", async () => {
    expect(await listClients({ q: "없는말" })).toEqual([]);
    expect(log.rpcs).toHaveLength(1);
    expect(log.queries).toHaveLength(0);
  });

  it("%·_·역슬래시는 이스케이프해서 넘긴다", async () => {
    await listClients({ q: "1%_\\" });
    expect(log.rpcs[0]![1].p_pattern).toBe(String.raw`%1\%\_\\%`);
  });
});
