import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { asUser, createDb, createUser, expectDbError, one, type Db } from "./harness";

let db: Db;
let admin: string;
let member: string;

beforeAll(async () => {
  db = await createDb();
  admin = await createUser(db, "hero-admin@example.com");
  member = await createUser(db, "hero-member@example.com");
  await db.query("insert into app.admins (user_id) values ($1)", [admin]);
});
afterAll(async () => { await db?.close(); });

it("관리자만 이미지를 교체·복원하고, 오래된 저장 요청은 변경을 덮어쓰지 않는다", async () => {
  const photo = readFileSync("public/brand/nadaum/luxury/hero-obsidian.jpg").toString("base64");
  const get = () => asUser(db, null, (tx) => one(tx, "select * from public.homepage_hero_image(true)"));
  const set = (user: string | null, revision: number, mime?: string, image?: string) =>
    asUser(db, user, (tx) => one<{ saved: boolean }>(tx,
      "select public.admin_set_homepage_hero_image($1, $2, $3) as saved", [revision, mime ?? null, image ?? null]));
  expect(await get()).toEqual({ revision: 0, mime_type: null, image_base64: null });
  await expectDbError(set(null, 0, "image/jpeg", photo), /permission denied/);
  await expectDbError(set(member, 0, "image/jpeg", photo), /FORBIDDEN/);
  await expectDbError(set(admin, 0, "image/png", photo), /VALIDATION/);
  await expectDbError(set(admin, 0, "image/svg+xml", "PHN2Zz4="), /VALIDATION/);
  expect(await set(admin, 0, "image/jpeg", photo)).toEqual({ saved: true });
  expect(await set(admin, 0)).toEqual({ saved: false });
  const publicImage = await get() as { revision: number; mime_type: string; image_base64: string };
  expect(publicImage.revision).toBe(1);
  expect(publicImage.mime_type).toBe("image/jpeg");
  expect(publicImage.image_base64.replaceAll(/\s/g, "")).toBe(photo);
  expect(await asUser(db, member, (tx) => one(tx, "select * from public.homepage_hero_image()")))
    .toEqual({ revision: 1, mime_type: "image/jpeg", image_base64: null });
  expect(await set(admin, 1)).toEqual({ saved: true });
  expect(await get()).toEqual({ revision: 2, mime_type: null, image_base64: null });
  expect(await one(db, "select count(*)::integer as n from public.admin_access_log where rpc = 'admin_set_homepage_hero_image'"))
    .toEqual({ n: 2 });
});
