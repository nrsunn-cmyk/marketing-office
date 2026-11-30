// CLIENT-SEARCH-INDUSTRY-01 D1(20261129003000): search_clients — 한 번 조회, RLS 그대로, 대량 일치, 글자 그대로(합성 데이터)
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, seedOwner, type Db, type Fixture } from "./harness";

let db: Db;
let me: Fixture;
let other: Fixture;
const esc = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`; // escapeLike 와 같은 규칙

beforeAll(async () => {
  db = await createDb();
  me = await seedOwner(db, "sc-me@example.test");
  other = await seedOwner(db, "sc-other@example.test");
  // 업종이 같은 고객 400명 + 미끼
  await db.query(
    "insert into public.clients (workspace_id, name, industry) select $1, '대량 고객 ' || lpad(g::text, 3, '0'), '꽃집' from generate_series(1, 400) g",
    [me.workspaceId],
  );
  await db.query("insert into public.clients (workspace_id, name, industry) values ($1, '1000 상회', '도매'), ($1, 'axb', null), ($1, 'a%b 백분율', '기타')", [me.workspaceId]);
  await db.query("insert into public.clients (workspace_id, name, industry, archived_at) values ($1, '보관된 꽃집', '꽃집', now())", [me.workspaceId]);
  await db.query("insert into public.clients (workspace_id, name, industry) values ($1, '남의 꽃집', '꽃집')", [other.workspaceId]);
}, 60_000);

const search = (user: string | null, ws: string, q: string, archived = false) =>
  asUser(db, user, async (tx) => (await tx.query<{ name: string }>("select name from public.search_clients($1, $2, $3)", [ws, esc(q), archived])).rows.map((r) => r.name));

describe("search_clients", () => {
  it("업종이 같은 400명도 한 번에, 이름 순, 보관은 기본 제외", async () => {
    const r = await search(me.userId, me.workspaceId, "꽃집");
    expect(r).toHaveLength(400);
    expect(r[0]).toBe("대량 고객 001");
    expect(r.at(-1)).toBe("대량 고객 400");
    expect(await search(me.userId, me.workspaceId, "꽃집", true)).toContain("보관된 꽃집");
  });

  it("RLS 그대로: 남의 업무실 id 를 넣어도 0건", async () => {
    expect(await search(me.userId, other.workspaceId, "꽃집")).toEqual([]);
    expect(await search(other.userId, other.workspaceId, "꽃집")).toEqual(["남의 꽃집"]);
  });

  it("% _ 는 글자 그대로(1000·axb 미끼 안 걸림)", async () => {
    expect(await search(me.userId, me.workspaceId, "%")).toEqual(["a%b 백분율"]);
    expect(await search(me.userId, me.workspaceId, "_")).toEqual([]);
    expect(await search(me.userId, me.workspaceId, "1000")).toEqual(["1000 상회"]);
  });

  it("익명은 실행 권한 없음", async () => {
    await expectDbError(search(null, me.workspaceId, "꽃집"), /permission denied/);
  });
});
