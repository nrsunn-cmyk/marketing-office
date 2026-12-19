import { beforeAll, expect, it } from "vitest";
import { asUser, createDb, createUser, type Db } from "./harness";

let db: Db;
let owner: string;
let other: string;

beforeAll(async () => {
  db = await createDb();
  owner = await createUser(db, "threads-cleanup-owner@example.test");
  other = await createUser(db, "threads-cleanup-other@example.test");
  await db.query("insert into app.admins (user_id) values ($1), ($2)", [owner, other]);
}, 60_000);

const q = (uid: string | null, sql: string, args: unknown[] = []) => asUser(db, uid, (tx) => tx.query(sql, args)).then((result) => result.rows);
const begin = (uid: string | null, path: string, confirmed = true) => q(uid, "select public.autokit_threads_image_begin_delete($1, $2) as state", [path, confirmed]);
const finish = (path: string) => q(owner, "select public.autokit_threads_image_finish_delete($1) as done", [path]);
const unlink = (path: string) => q(owner, "delete from storage.objects where bucket_id = 'autokit-post-images' and name = $1 returning name", [path]);
const available = () => q(owner, "select path, retry from public.autokit_threads_images_for_cleanup()");
const url = (path: string) => "https://example.test/storage/v1/object/public/autokit-post-images/" + path;

async function register(aged = true) {
  const path = owner + "/threads/" + crypto.randomUUID() + ".png";
  await q(owner, "select public.autokit_threads_image_register($1)", [path]);
  await q(owner, "insert into storage.objects (bucket_id, name, created_at) values ('autokit-post-images', $1, now() - interval '2 hours')", [path]);
  if (aged) await db.query("update public.autokit_threads_images set created_at = now() - interval '4 hours' where path = $1", [path]);
  return path;
}

async function attach(path: string, column: "content" | "image_url" = "image_url") {
  const rows = await q(owner, "insert into public.autokit_threads_posts (user_id, content, image_url) values ($1, $2, $3) returning id",
    [owner, column === "content" ? url(path) : "사진", column === "image_url" ? url(path) : null]);
  return rows[0] as { id: string };
}

it("미리보기 후 새 글에 참조가 생기면 삭제를 막고, 삭제가 예약되면 새 참조를 막는다", async () => {
  const path = await register();
  expect(await available()).toContainEqual({ path, retry: false });
  const post = await attach(path.replace("/threads/", "%2Fthreads%2F"));
  expect(await begin(owner, path)).toEqual([{ state: "blocked" }]);
  expect(await unlink(path)).toEqual([]);
  await q(owner, "delete from public.autokit_threads_posts where id = $1", [post.id]);
  expect(await begin(owner, path)).toEqual([{ state: "deleting" }]);
  await expect(attach(path)).rejects.toThrow(/threads_image_unavailable/);
  await expect(attach(path, "content")).rejects.toThrow(/threads_image_unavailable/);
  expect(await unlink(path)).toEqual([{ name: path }]);
  expect(await finish(path)).toEqual([{ done: true }]);
  expect(await begin(owner, path)).toEqual([{ state: "deleted" }]);
  await expect(attach(path)).rejects.toThrow(/threads_image_unavailable/);
});

it("게시를 시도한 이미지와 기존 경로는 앱 참조가 사라져도 보존한다", async () => {
  const path = await register();
  const post = await attach(path);
  await q(owner, "update public.autokit_threads_posts set status = 'publishing' where id = $1", [post.id]);
  await q(owner, "update public.autokit_threads_posts set status = 'failed' where id = $1", [post.id]);
  await q(owner, "delete from public.autokit_threads_posts where id = $1", [post.id]);
  expect(await begin(owner, path)).toEqual([{ state: "blocked" }]);
  expect(await available()).not.toContainEqual({ path, retry: false });
  const legacy = owner + "/" + crypto.randomUUID() + ".png";
  await q(owner, "insert into storage.objects (bucket_id, name) values ('autokit-post-images', $1)", [legacy]);
  expect(await begin(owner, legacy)).toEqual([{ state: "blocked" }]);
});

it("명시 확인, 소유권, 등록된 업로드 시간과 실패 복구 상태를 검사한다", async () => {
  const fresh = await register(false);
  expect(await begin(owner, fresh)).toEqual([{ state: "blocked" }]);
  const path = await register();
  expect(await begin(owner, path, false)).toEqual([{ state: "blocked" }]);
  expect(await begin(other, path)).toEqual([{ state: "blocked" }]);
  await expect(begin(null, path)).rejects.toThrow();
  expect(await begin(owner, path)).toEqual([{ state: "deleting" }]);
  expect(await finish(path)).toEqual([{ done: false }]);
  expect(await available()).toContainEqual({ path, retry: true });
  expect(await begin(owner, path)).toEqual([{ state: "deleting" }]);
  expect(await unlink(path)).toEqual([{ name: path }]);
  expect(await finish(path)).toEqual([{ done: true }]);
  expect(await finish(path)).toEqual([{ done: true }]);
  await expect(q(owner, "insert into storage.objects (bucket_id, name) values ('autokit-post-images', $1)", [path])).rejects.toThrow(/row-level security/);
});
