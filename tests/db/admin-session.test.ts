// ADMIN-SESSION-CHECK-01: 로그아웃·정지된 관리자의 남은 토큰은 관리자 확인(app.is_admin)에서 바로 거절(20261211023000)
import { beforeAll, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let adminId: string;
let otherId: string;

/** 실제 PostgREST 처럼 토큰 내용(request.jwt.claims)을 넣고 부른다. sid 가 undefined 면 session_id 칸이 없는 토큰 */
const call = (uid: string, sid: unknown, sql: string) =>
  asUser(db, uid, async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(sid === undefined ? { sub: uid } : { sub: uid, session_id: sid })]);
    return one<{ r: unknown }>(tx, `select ${sql} as r`);
  }).then((x) => x.r);
const whoami = (uid: string, sid: unknown) => call(uid, sid, "public.admin_whoami()");
const session = async (uid: string) => (await one<{ id: string }>(db, "insert into auth.sessions (user_id) values ($1) returning id", [uid])).id;

beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "as-admin@example.test")).userId;
  otherId = (await seedOwner(db, "as-other@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성'), ($2, '합성')", [adminId, otherId]);
}, 60_000);

it("살아 있는 세션의 관리자는 그대로 통과(화면 확인·관리자 RPC)", async () => {
  const sid = await session(adminId);
  expect(await whoami(adminId, sid)).toBe(true);
  expect(Number(await call(adminId, sid, "(select count(*) from public.admin_list_admins())"))).toBe(2);
});

it("세션이 지워지면(로그아웃·모든 기기 로그아웃) 같은 토큰으로 바로 막힌다", async () => {
  const sid = await session(adminId);
  const keep = await session(adminId); // 다른 기기
  await db.query("delete from auth.sessions where id = $1", [sid]);
  expect(await whoami(adminId, sid)).toBe(false);
  await expectDbError(call(adminId, sid, "(select count(*) from public.admin_list_admins())"), /FORBIDDEN/);
  expect(await whoami(adminId, keep)).toBe(true); // 남은 기기는 그대로
});

it("정지(ban) 중이면 세션이 있어도 막히고, 정지가 끝나면 다시 통과", async () => {
  const sid = await session(otherId);
  await db.query("update auth.users set banned_until = now() + interval '1 day' where id = $1", [otherId]);
  expect(await whoami(otherId, sid)).toBe(false);
  expect(await whoami(otherId, undefined)).toBe(false);
  await expectDbError(call(otherId, sid, "(select count(*) from public.admin_list_admins())"), /FORBIDDEN/);
  await db.query("update auth.users set banned_until = now() - interval '1 second' where id = $1", [otherId]);
  expect(await whoami(otherId, sid)).toBe(true);
});

it("남의 세션 id, 깨진 값, 없는 세션, session_id 칸이 없는 토큰은 모두 거절", async () => {
  const theirs = await session(otherId);
  expect(await whoami(adminId, theirs)).toBe(false);
  for (const bad of ["", "x", "'; select 1 --", "00000000-0000-0000-0000-00000000000g"]) expect(await whoami(adminId, bad)).toBe(false);
  expect(await whoami(adminId, "00000000-0000-4000-8000-000000000000")).toBe(false); // 없는 세션
  expect(await whoami(adminId, undefined)).toBe(false);
});

it("형식이 깨진 session_id 는 오류 없이 false·FORBIDDEN 이고, 대문자로 온 정상 id 는 통과(ADMIN-SESSION-SID-SAFE)", async () => {
  const sid = await session(adminId);
  for (const bad of [123, { a: 1 }, ["x"], true, `${sid} `, ` ${sid}`, "zzz"]) {
    expect(await whoami(adminId, bad)).toBe(false);
    await expectDbError(call(adminId, bad, "(select count(*) from public.admin_list_admins())"), /FORBIDDEN/);
  }
  expect(await whoami(adminId, sid.toUpperCase())).toBe(true);
});

it("관리자 명단에서 빼면 지금처럼 바로 막힌다. 일반 계정은 세션이 있어도 아니다", async () => {
  const { userId: plain } = await seedOwner(db, "as-plain@example.test");
  expect(await whoami(plain, await session(plain))).toBe(false);
  const sid = await session(otherId);
  await db.query("delete from app.admins where user_id = $1", [otherId]);
  expect(await whoami(otherId, sid)).toBe(false);
});

it("안쪽 확인 함수는 밖에서 부를 수 없다", async () => {
  await expectDbError(call(adminId, undefined, "app.session_alive()"), /permission denied/);
});

it("시험 하네스(asUser)도 실제 토큰처럼 살아 있는 세션을 넣는다", async () => {
  expect(await asUser(db, adminId, (tx) => one<{ r: boolean }>(tx, "select public.admin_whoami() as r"))).toEqual({ r: true });
});
