import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, createUser, type Db } from "./harness";

let db: Db;
let admin: string;
let other: string;
let member: string;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, "archive-admin@example.test");
  other = await createUser(db, "archive-other@example.test");
  member = await createUser(db, "archive-member@example.test");
  await db.query("insert into app.admins (user_id) values ($1), ($2)", [admin, other]);
}, 60_000);

const create = (uid: string, req = randomUUID(), options: { owner?: string; mode?: string; title?: string; data?: string } = {}) =>
  asUser(db, uid, async (tx) => (await tx.query<{ id: string }>(
    `insert into public.autokit_audio_archives (user_id, request_id, mode, title, genre_or_lang, prompt_text, result_json)
       values ($1, $2, $3, $4, '재즈', repeat('노래 ', 160), $5)
       on conflict (user_id, request_id) do nothing returning id`,
    [options.owner ?? uid, req, options.mode ?? "music", options.title ?? "보관 결과",
      options.data ?? JSON.stringify({ mode: options.mode ?? "music", data: {} })],
  )).rows[0]?.id);

const list = (uid: string | null, mode: string | null = null, q = "") =>
  asUser(db, uid, async (tx) => (await tx.query<{ id: string; prompt_text: string }>(
    "select * from public.autokit_list_audio_archives($1, $2)",
    [mode, q],
  )).rows);

describe("음악 보관함 DB", () => {
  it("같은 사용자와 요청 번호는 한 행만 저장하고 다른 사용자의 같은 번호는 허용한다", async () => {
    const requestId = randomUUID();
    expect(await create(admin, requestId)).toBeTruthy();
    expect(await create(admin, requestId)).toBeUndefined();
    expect(await create(other, requestId)).toBeTruthy();
  });

  it("모드와 검색어를 적용하고 목록에서 전체 결과와 프롬프트 전문을 제외한다", async () => {
    const id = await create(admin, randomUUID(), { title: "회의 100%_완료", mode: "speech" });
    const rows = await list(admin, "speech", "100%_");
    expect(rows).toMatchObject([{ id, mode: "speech", title: "회의 100%_완료" }]);
    expect(rows[0]).not.toHaveProperty("result_json");
    expect(String(rows[0]?.prompt_text)).toHaveLength(240);
    expect(await list(admin, "music", "100%_")).toEqual([]);
    expect(await list(admin, "speech", "100__")).toEqual([]);
    expect(await list(admin, "speech", "재즈")).toContainEqual(expect.objectContaining({ id }));
  });

  it("다른 관리자나 일반 사용자·비로그인은 접근할 수 없고 본인이 삭제할 수 있다", async () => {
    const id = await create(admin);
    const read = (uid: string) => asUser(db, uid, (tx) =>
      tx.query("select result_json from public.autokit_audio_archives where id = $1", [id]));
    const remove = (uid: string) => asUser(db, uid, (tx) =>
      tx.query("delete from public.autokit_audio_archives where id = $1 returning id", [id]));
    expect((await read(other)).rows).toEqual([]);
    expect((await remove(other)).rows).toEqual([]);
    expect((await read(member)).rows).toEqual([]);
    await expect(list(null)).rejects.toThrow(/permission denied/);
    await expect(create(other, randomUUID(), { owner: admin })).rejects.toThrow(/row-level security/);
    await expect(create(member)).rejects.toThrow(/row-level security/);
    expect((await read(admin)).rows).toEqual([{ result_json: { mode: "music", data: {} } }]);
    expect((await remove(admin)).rows).toEqual([{ id }]);
  });

  it("정지된 관리자는 자기 목록·상세·저장·삭제 모두 차단된다", async () => {
    const id = await create(admin);
    await db.query("update auth.users set banned_until = now() + interval '1 day' where id = $1", [admin]);
    try {
      expect(await list(admin)).toEqual([]);
      await expect(create(admin)).rejects.toThrow(/row-level security/);
      const rows = await asUser(db, admin, async (tx) => [
        (await tx.query("select id from public.autokit_audio_archives where id = $1", [id])).rows,
        (await tx.query("delete from public.autokit_audio_archives where id = $1 returning id", [id])).rows,
      ]);
      expect(rows).toEqual([[], []]);
    } finally {
      await db.query("update auth.users set banned_until = null where id = $1", [admin]);
    }
  });

  it("분석 모드 불일치와 유효하지 않은 결과를 거절한다", async () => {
    for (const data of ['{}', '{"mode":"speech","data":{}}', '{"mode":"music","data":[]}']) {
      await expect(create(admin, randomUUID(), { data })).rejects.toThrow(/check constraint/);
    }
  });
});
