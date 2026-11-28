// PROJECT-EDIT-BACKEND-01 (AUDIT-06 D1): updateProjectDetails 가 보내는 것과 같은 UPDATE 를 로그인 역할로 실행한다(합성 데이터)
// migration 없이 되는 근거: PERM-CLEANUP 뒤에도 projects UPDATE 권한·RLS projects_update 가 남아 있고, guard_update 가 revision 을 올린다.
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db, type Fixture } from "./harness";

let db: Db;
let me: Fixture;
let other: Fixture;
beforeAll(async () => {
  db = await createDb();
  me = await seedOwner(db, "pedit-me@example.test");
  other = await seedOwner(db, "pedit-other@example.test");
}, 60_000);

/** 서버 함수와 같은 조건: workspace·id·revision·보관 아님 */
const edit = (who: string, ws: string, id: string, rev: number, title: string, budget: number | null, due: string | null) =>
  asUser(db, who, (tx) =>
    tx.query<{ id: string; revision: number }>(
      `update public.projects set title = $1, budget_won = $2, due_at = $3
        where workspace_id = $4 and id = $5 and revision = $6 and status <> 'archived' returning id, revision`,
      [title, budget, due, ws, id, rev],
    ),
  );
const proj = (id: string) =>
  one<{ title: string; budget_won: number | null; due_at: string | null; revision: number; updated_at: string }>(
    db, "select title, budget_won, due_at::text, revision, updated_at::text from public.projects where id = $1", [id],
  );

describe("프로젝트 정보 수정(로그인 역할 직접 UPDATE)", () => {
  it("권한: authenticated 는 projects UPDATE 가능·DELETE 불가, anon 은 둘 다 불가", async () => {
    const p = await one<{ au: boolean; ad: boolean; nu: boolean }>(
      db,
      `select has_table_privilege('authenticated', 'public.projects', 'update') as au,
              has_table_privilege('authenticated', 'public.projects', 'delete') as ad,
              has_table_privilege('anon', 'public.projects', 'update') as nu`,
    );
    expect(p).toEqual({ au: true, ad: false, nu: false });
  });

  it("본인·맞는 revision 이면 1행, revision 이 1 오르고 updated_at 이 바뀐다. 빈 예산·납기는 null 로 지운다", async () => {
    const before = await proj(me.projectA);
    const r = await edit(me.userId, me.workspaceId, me.projectA, before.revision, "A 로고 리뉴얼", 1_500_000, "2026-12-31");
    expect(r.rows).toEqual([{ id: me.projectA, revision: before.revision + 1 }]);
    const after = await proj(me.projectA);
    expect(after).toMatchObject({ title: "A 로고 리뉴얼", budget_won: 1_500_000, due_at: "2026-12-31", revision: before.revision + 1 });
    expect(after.updated_at).not.toBe(before.updated_at);
    const r2 = await edit(me.userId, me.workspaceId, me.projectA, after.revision, "A 로고 리뉴얼", null, null);
    expect(r2.rows).toHaveLength(1);
    expect(await proj(me.projectA)).toMatchObject({ budget_won: null, due_at: null, revision: before.revision + 2 });
  });

  it("옛 revision 이면 0행(먼저 수정됨), 값은 그대로", async () => {
    const cur = await proj(me.projectB);
    const r = await edit(me.userId, me.workspaceId, me.projectB, cur.revision - 1 || 999, "끼어든 제목", null, null);
    expect(r.rows).toHaveLength(0);
    expect((await proj(me.projectB)).title).toBe(cur.title);
  });

  it("남의 업무실 프로젝트는 0행(자기 업무실 id 를 넣어도, 남의 업무실 id 를 넣어도)", async () => {
    const cur = await proj(other.projectA);
    expect((await edit(me.userId, me.workspaceId, other.projectA, cur.revision, "남의 것", null, null)).rows).toHaveLength(0);
    expect((await edit(me.userId, other.workspaceId, other.projectA, cur.revision, "남의 것", null, null)).rows).toHaveLength(0);
    expect((await proj(other.projectA)).title).toBe(cur.title);
  });

  it("보관(archived) 프로젝트는 0행, 보관을 풀면 다시 고칠 수 있다", async () => {
    await asUser(db, other.userId, (tx) => tx.query("update public.projects set status = 'archived' where id = $1", [other.projectB]));
    const cur = await proj(other.projectB);
    expect((await edit(other.userId, other.workspaceId, other.projectB, cur.revision, "보관 중 수정", null, null)).rows).toHaveLength(0);
    await asUser(db, other.userId, (tx) => tx.query("update public.projects set status = 'active' where id = $1", [other.projectB]));
    const back = await proj(other.projectB);
    expect((await edit(other.userId, other.workspaceId, other.projectB, back.revision, "보관 푼 뒤 수정", null, null)).rows).toHaveLength(1);
  });

  it("표 규칙: 빈 제목·음수 예산은 DB 가 거절하고, 유형·고객은 바꿀 수 없다", async () => {
    const cur = await proj(me.projectA);
    await expectDbError(edit(me.userId, me.workspaceId, me.projectA, cur.revision, "   ", null, null), /check constraint/);
    await expectDbError(edit(me.userId, me.workspaceId, me.projectA, cur.revision, "제목", -1, null), /check constraint/);
    await expectDbError(
      asUser(db, me.userId, (tx) => tx.query("update public.projects set client_id = $1 where id = $2", [me.clientB, me.projectA])),
      /FROZEN_COLUMN/,
    );
  });
});
