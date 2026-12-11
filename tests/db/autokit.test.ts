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

describe("쓰레드 예약 실행", () => {
  const TOKEN = "ak_" + "a".repeat(64);
  const anon = (sql: string, args: unknown[]) => asUser(db, null, (tx) => tx.query<{ r: never }>(`select ${sql} as r`, args)).then((x) => x.rows[0]!.r as unknown);
  const post = (uid: string, at: string, content: string) =>
    asUser(db, uid, (tx) => tx.query("insert into public.autokit_threads_posts (user_id, content, status, scheduled_at) values ($1, $3, 'scheduled', now() + $2::interval)", [uid, at, content]));
  const statusOf = async (content: string) => (await db.query<{ status: string }>("select status from public.autokit_threads_posts where content = $1", [content])).rows[0]!.status;

  it("토큰 주인의 시각이 된 글만 한 번 가져가고, 결과를 적고, 남은 예약이 없으면 쉰다", async () => {
    await asUser(db, admin, (tx) => tx.query("insert into public.autokit_member_scheduler (user_id, program, token_hash, active) values ($1, 'threads', encode(sha256(convert_to($2, 'UTF8')), 'hex'), true)", [admin, TOKEN]));
    await post(admin, "-1 minute", "지금");
    await post(admin, "-25 hours", "늦음");
    await post(admin, "1 hour", "나중");
    await post(admin2, "-1 minute", "남의 글");
    expect(await anon("public.autokit_threads_claim($1)", ["ak_" + "b".repeat(64)])).toBeNull();
    const c = (await anon("public.autokit_threads_claim($1)", [TOKEN])) as { userId: string; posts: { id: string; content: string }[] };
    expect([c.userId, c.posts.map((x) => x.content)]).toEqual([admin, ["지금"]]);
    expect([await statusOf("늦음"), await statusOf("나중"), await statusOf("남의 글")]).toEqual(["failed", "scheduled", "scheduled"]);
    expect(((await anon("public.autokit_threads_claim($1)", [TOKEN])) as typeof c).posts).toEqual([]);
    await anon("public.autokit_threads_finish($1, $2, $3)", [TOKEN, c.posts[0]!.id, JSON.stringify({ ok: true, threadsPostId: "t1" })]);
    expect(await statusOf("지금")).toBe("published");
    expect(await anon("public.autokit_threads_idle($1)", [TOKEN])).toBe(false);
    await db.query("update public.autokit_threads_posts set status = 'draft' where content = '나중'");
    expect(await anon("public.autokit_threads_idle($1)", [TOKEN])).toBe(true);
  });
  it("「게시 중」에서 10분 넘게 멈춘 글만 실패로 돌리고, 그 전에는 쉬지 않는다", async () => {
    const add = (content: string, age: string) => db.query("insert into public.autokit_threads_posts (user_id, content, status, updated_at) values ($1, $2, 'publishing', now() - $3::interval)", [admin, content, age]);
    await add("멈춤", "11 minutes");
    await add("올리는 중", "1 minute");
    await anon("public.autokit_threads_claim($1)", [TOKEN]);
    expect([await statusOf("멈춤"), await statusOf("올리는 중")]).toEqual(["failed", "publishing"]);
    expect(await anon("public.autokit_threads_idle($1)", [TOKEN])).toBe(false);
    await db.query("delete from public.autokit_threads_posts where content in ('멈춤', '올리는 중')");
  });
  it("일시정지면 글을 내주지 않고, 관리자에서 빠지면 토큰이 무효다", async () => {
    await post(admin, "-1 minute", "정지 중");
    await asUser(db, admin, (tx) => tx.query("update public.autokit_member_scheduler set paused = true"));
    expect(await anon("public.autokit_threads_claim($1)", [TOKEN])).toMatchObject({ paused: true, posts: [] });
    await db.query("delete from app.admins where user_id = $1", [admin]);
    expect(await anon("public.autokit_threads_claim($1)", [TOKEN])).toBeNull();
    await db.query("insert into app.admins (user_id) values ($1)", [admin]);
  });
  it("비관리자는 쓰레드 표에 못 쓰고, Meta 콜백 함수는 서버 서명이 없으면 거절한다", async () => {
    await expect(post(member, "1 hour", "x")).rejects.toThrow();
    await expect(anon("public.autokit_threads_meta('t', null, 1, gen_random_uuid(), 'bad')", [])).rejects.toThrow(/BAD_SIGNATURE/);
  });
});

describe("인스타 예약 실행", () => {
  const TOKEN = "ak_" + "c".repeat(64);
  const anon = (sql: string, args: unknown[]) => asUser(db, null, (tx) => tx.query<{ r: never }>(`select ${sql} as r`, args)).then((x) => x.rows[0]!.r as unknown);

  it("이미지를 순서대로 내주고, 다른 도구의 토큰·남의 글은 안 되고, 게시 시각을 적는다", async () => {
    await asUser(db, admin, (tx) => tx.query("insert into public.autokit_member_scheduler (user_id, program, token_hash, active) values ($1, 'insta', encode(sha256(convert_to($2, 'UTF8')), 'hex'), true)", [admin, TOKEN]));
    const id = (await asUser(db, admin, (tx) => tx.query<{ id: string }>("insert into public.autokit_insta_posts (user_id, caption, hashtags, status, scheduled_at) values ($1, '글', '{태그}', 'scheduled', now() - interval '1 minute') returning id", [admin]))).rows[0]!.id;
    await asUser(db, admin, (tx) => tx.query("insert into public.autokit_insta_post_slides (post_id, user_id, slide_order, image_url) values ($1, $2, 2, 'u2'), ($1, $2, 1, 'u1')", [id, admin]));
    await expect(asUser(db, admin2, (tx) => tx.query("insert into public.autokit_insta_post_slides (post_id, user_id, slide_order, image_url) values ($1, $2, 3, 'x')", [id, admin2]))).rejects.toThrow(/foreign key/);
    expect(await anon("public.autokit_insta_claim($1)", ["ak_" + "a".repeat(64)])).toBeNull(); // 쓰레드 토큰
    expect(await anon("public.autokit_insta_claim($1)", [TOKEN])).toMatchObject({ userId: admin, posts: [{ id, caption: "글", hashtags: ["태그"], image_urls: ["u1", "u2"] }] });
    expect(await anon("public.autokit_insta_claim($1)", [TOKEN])).toMatchObject({ posts: [] });
    await anon("public.autokit_insta_finish($1, $2, $3)", [TOKEN, id, JSON.stringify({ ok: true, mediaId: "m1", permalink: "p1" })]);
    expect((await db.query("select status, ig_media_id, published_at is not null as at from public.autokit_insta_posts where id = $1", [id])).rows[0]).toEqual({ status: "published", ig_media_id: "m1", at: true });
    expect(await anon("public.autokit_insta_idle($1)", [TOKEN])).toBe(true);
  });
  it("「게시 중」에서 10분 넘게 멈춘 글은 실패로 돌린다", async () => {
    const id = (await db.query<{ id: string }>("insert into public.autokit_insta_posts (user_id, caption, status, updated_at) values ($1, '멈춤', 'publishing', now() - interval '11 minutes') returning id", [admin])).rows[0]!.id;
    await anon("public.autokit_insta_claim($1)", [TOKEN]);
    expect((await db.query("select status from public.autokit_insta_posts where id = $1", [id])).rows[0]).toEqual({ status: "failed" });
  });
  it("비관리자는 인스타 표에 못 쓴다", async () => {
    await expect(asUser(db, member, (tx) => tx.query("insert into public.autokit_insta_posts (user_id, caption) values ($1, 'x')", [member]))).rejects.toThrow();
  });
});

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

describe("블로그 확장 연결", () => {
  const TOKEN = "pat_" + "d".repeat(64);
  const anon = (sql: string, args: unknown[]) => asUser(db, null, (tx) => tx.query<{ r: never }>(`select ${sql} as r`, args)).then((x) => x.rows[0]!.r as unknown);
  const own = (sql: string, args: unknown[]) => asUser(db, admin, (tx) => tx.query<{ id: number }>(sql, args)).then((x) => x.rows[0]?.id);

  it("연결 코드 주인의 보낸 글만 한 번 가져가고, 옛 실행·남의 코드의 보고는 막는다", async () => {
    await own("insert into public.autokit_blog_extension_tokens (user_id, token_hash) values ($1, encode(sha256(convert_to($2, 'UTF8')), 'hex'))", [admin, TOKEN]);
    const id = await own("insert into public.autokit_blog_posts (user_id, title, content, extension_handoff_at) values ($1, '글', '본문', now()) returning id", [admin]);
    await own("insert into public.autokit_blog_posts (user_id, title, content) values ($1, '안 보낸 글', '본문')", [admin]);
    expect(await anon("public.autokit_blog_ext_claim($1)", ["pat_" + "e".repeat(64)])).toBeNull();
    expect(await anon("public.autokit_blog_ext_me($1)", [TOKEN])).toBe("ak-admin@example.com");
    const got = (await anon("public.autokit_blog_ext_claim($1)", [TOKEN])) as { post: { id: number; runId: string } };
    expect(got.post.id).toBe(id);
    expect(await anon("public.autokit_blog_ext_claim($1)", [TOKEN])).toEqual({ post: null });
    const report = (run: string, status: string, token = TOKEN) => anon("public.autokit_blog_ext_report($1, $2, $3, $4)", [token, id, run, status]);
    expect(await report("00000000-0000-0000-0000-000000000000", "completed")).toBe("superseded");
    expect(await report(got.post.runId, "completed", "x")).toBe("unauthorized");
    expect(await report(got.post.runId, "alive")).toBe("ok");
    expect(await report(got.post.runId, "publish_ready")).toBe("ok");
    expect(await report(got.post.runId, "failed")).toBe("conflict");
    await own("update public.autokit_blog_extension_tokens set revoked_at = now() where user_id = $1", [admin]);
    expect(await anon("public.autokit_blog_ext_me($1)", [TOKEN])).toBeNull();
  });
  it("비관리자는 못 쓰고, 다른 관리자는 남의 글에 카테고리를 못 붙인다", async () => {
    await expect(asUser(db, member, (tx) => tx.query("insert into public.autokit_blog_posts (user_id, title, content) values ($1, 'x', 'x')", [member]))).rejects.toThrow();
    const post = await own("select id from public.autokit_blog_posts limit 1", []);
    await expect(
      asUser(db, admin2, async (tx) => {
        const c = (await tx.query<{ id: number }>("insert into public.autokit_blog_categories (user_id, name, slug) values ($1, 'x', 'x') returning id", [admin2])).rows[0]!.id;
        await tx.query("insert into public.autokit_blog_post_categories (post_id, category_id) values ($1, $2)", [post, c]);
      }),
    ).rejects.toThrow(/row-level security/);
  });
});
