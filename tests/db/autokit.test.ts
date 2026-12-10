/** AUTOKIT-RESTORE-01: 자동화 도구 표·파일은 관리자 본인 것만. 비관리자·다른 관리자·비로그인은 막힌다. */
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createDb, createUser, type Db } from "./harness";

let db: Db, admin: string, admin2: string, member: string;
beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, "ak-admin@example.com");
  admin2 = await createUser(db, "ak-admin2@example.com");
  member = await createUser(db, "ak-member@example.com");
  await db.query("insert into app.admins (user_id) values ($1), ($2)", [admin, admin2]);
}, 60_000);

const addKey = (uid: string, owner = uid, key = "v1.암호문") =>
  asUser(db, uid, (tx) => tx.query("insert into public.autokit_api_keys (user_id, provider, api_key) values ($1, 'gemini', $2)", [owner, key]));
const addAnalysis = (uid: string) =>
  asUser(db, uid, (tx) => tx.query("insert into public.autokit_sda_analyses (user_id, engine, image_path, result) values ($1, '{}', 'x', '{}')", [uid]));
const addVideo = (uid: string) =>
  asUser(db, uid, async (tx) => {
    await tx.query("insert into public.autokit_svs_projects (user_id) values ($1)", [uid]);
    await tx.query("insert into public.autokit_svs_saved_prompts (user_id) values ($1)", [uid]);
  });
const addFile = (uid: string, name: string) => asUser(db, uid, (tx) => tx.query("insert into storage.objects (bucket_id, name) values ('autokit-images', $1)", [name]));

describe("자동화 도구 권한", () => {
  it("관리자는 본인 것을 저장하고 본인만 본다", async () => {
    await addKey(admin);
    await addAnalysis(admin);
    await addVideo(admin);
    await addFile(admin, `${admin}/a.webp`);
    for (const t of ["public.autokit_api_keys", "public.autokit_sda_analyses", "public.autokit_svs_projects", "public.autokit_svs_saved_prompts"]) {
      expect((await asUser(db, admin, (tx) => tx.query(`select 1 from ${t}`))).rows.length).toBe(1);
      expect((await asUser(db, admin2, (tx) => tx.query(`select 1 from ${t}`))).rows.length).toBe(0);
      await expect(asUser(db, null, (tx) => tx.query(`select 1 from ${t}`))).rejects.toThrow();
    }
    const files = (uid: string) => asUser(db, uid, (tx) => tx.query("select 1 from storage.objects where bucket_id = 'autokit-images'"));
    expect((await files(admin)).rows.length).toBe(1);
    expect((await files(admin2)).rows.length).toBe(0);
  });
  it("비관리자, 남의 이름, 남의 폴더, 암호화 안 된 키는 막는다", async () => {
    await expect(addKey(member)).rejects.toThrow();
    await expect(addAnalysis(member)).rejects.toThrow();
    await expect(addVideo(member)).rejects.toThrow();
    await expect(addFile(member, `${member}/a.webp`)).rejects.toThrow();
    await expect(addKey(admin2, admin)).rejects.toThrow();
    await expect(addFile(admin2, `${admin}/b.webp`)).rejects.toThrow();
    await expect(addKey(admin2, admin2, "AIza-원문")).rejects.toThrow();
  });
});
