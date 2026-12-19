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
  it("정지된 관리자의 토큰은 claim·finish·idle 모두 무효이고, 정지가 풀리면 다시 통한다(CLAIM-BAN-GUARD-01)", async () => {
    await asUser(db, admin, (tx) => tx.query("update public.autokit_member_scheduler set paused = false"));
    await db.query("update public.autokit_threads_posts set status = 'draft' where content = '정지 중'");
    await post(admin, "-1 minute", "정지된 주인");
    const live = (await db.query<{ id: string }>("insert into public.autokit_threads_posts (user_id, content, status) values ($1, '게시 중 정지', 'publishing') returning id", [admin])).rows[0]!.id;
    await db.query("update auth.users set banned_until = now() + interval '1 day' where id = $1", [admin]);
    try {
      expect(await anon("public.autokit_threads_claim($1)", [TOKEN])).toBeNull();
      await anon("public.autokit_threads_finish($1, $2, $3)", [TOKEN, live, JSON.stringify({ ok: true, threadsPostId: "t9" })]);
      expect(await anon("public.autokit_threads_idle($1)", [TOKEN])).toBeNull();
      expect([await statusOf("정지된 주인"), await statusOf("게시 중 정지")]).toEqual(["scheduled", "publishing"]);
    } finally {
      await db.query("update auth.users set banned_until = now() - interval '1 second' where id = $1", [admin]);
    }
    const c = (await anon("public.autokit_threads_claim($1)", [TOKEN])) as { posts: { content: string }[] };
    expect(c.posts.map((x) => x.content)).toEqual(["정지된 주인"]);
    await db.query("delete from public.autokit_threads_posts where content in ('정지된 주인', '게시 중 정지')");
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
  it("카드뉴스 스튜디오 글(post_type card_news)도 같은 예약 실행으로 장 순서대로 집힌다(AUTOKIT-CARDNEWS-02)", async () => {
    const id = (await asUser(db, admin, (tx) => tx.query<{ id: string }>("insert into public.autokit_insta_posts (user_id, post_type, caption, status, scheduled_at) values ($1, 'card_news', '카드', 'scheduled', now() - interval '1 minute') returning id", [admin]))).rows[0]!.id;
    await asUser(db, admin, (tx) => tx.query("insert into public.autokit_insta_post_slides (post_id, user_id, slide_order, image_url) values ($1, $2, 2, 'c2'), ($1, $2, 1, 'c1')", [id, admin]));
    expect(await anon("public.autokit_insta_claim($1)", [TOKEN])).toMatchObject({ posts: [{ id, caption: "카드", image_urls: ["c1", "c2"] }] });
    await expect(asUser(db, admin, (tx) => tx.query("insert into public.autokit_insta_posts (user_id, post_type, caption) values ($1, 'reels', 'x')", [admin]))).rejects.toThrow(/check/);
  });
  it("정지된 관리자의 토큰은 예약 글을 내주지 않고 결과 보고도 적지 않으며, 정지가 풀리면 다시 통한다(CLAIM-BAN-GUARD-01)", async () => {
    const add = (caption: string, status: string) =>
      db.query<{ id: string }>("insert into public.autokit_insta_posts (user_id, caption, status, scheduled_at) values ($1, $2, $3, now() - interval '1 minute') returning id", [admin, caption, status]).then((x) => x.rows[0]!.id);
    const statusOf = async (id: string) => (await db.query<{ status: string }>("select status from public.autokit_insta_posts where id = $1", [id])).rows[0]!.status;
    const due = await add("정지된 주인", "scheduled");
    const live = await add("게시 중 정지", "publishing");
    await db.query("update auth.users set banned_until = now() + interval '1 day' where id = $1", [admin]);
    try {
      expect(await anon("public.autokit_insta_claim($1)", [TOKEN])).toBeNull();
      await anon("public.autokit_insta_finish($1, $2, $3)", [TOKEN, live, JSON.stringify({ ok: true, mediaId: "m9", permalink: "p9" })]);
      expect(await anon("public.autokit_insta_idle($1)", [TOKEN])).toBeNull();
      expect([await statusOf(due), await statusOf(live)]).toEqual(["scheduled", "publishing"]);
    } finally {
      await db.query("update auth.users set banned_until = now() - interval '1 second' where id = $1", [admin]);
    }
    expect(await anon("public.autokit_insta_claim($1)", [TOKEN])).toMatchObject({ posts: [{ id: due, caption: "정지된 주인" }] });
    await db.query("delete from public.autokit_insta_posts where id in ($1, $2)", [due, live]);
  });
  it("비관리자는 인스타 표에 못 쓴다", async () => {
    await expect(asUser(db, member, (tx) => tx.query("insert into public.autokit_insta_posts (user_id, caption) values ($1, 'x')", [member]))).rejects.toThrow();
  });
});

describe("자동화 도구 권한", () => {
  it("관리자는 본인 것을 저장하고 본인만 본다(API 키는 공용이라 아래에서 따로)", async () => {
    await addKey(admin);
    await addAnalysis(admin);
    await addVideo(admin);
    await addFile(admin, `${admin}/a.webp`);
    for (const t of ["public.autokit_sda_analyses", "public.autokit_svs_projects", "public.autokit_svs_saved_prompts"]) {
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

describe("티스토리 확장 연결(AUTOKIT-TISTORY-01)", () => {
  const TOKEN = "pat_" + "7".repeat(64);
  const anon = (sql: string, args: unknown[]) => asUser(db, null, (tx) => tx.query<{ r: never }>(`select ${sql} as r`, args)).then((x) => x.rows[0]!.r as unknown);
  const own = (sql: string, args: unknown[]) => asUser(db, admin, (tx) => tx.query<{ id: number }>(sql, args)).then((x) => x.rows[0]?.id);
  const auto = (state: string) => JSON.stringify({ timing: "now", automation: { mode: "auto", state } });

  it("관리자 본인 행만: 비관리자·비로그인은 못 쓰고, 다른 관리자 카테고리를 내 글에 붙이지 못한다", async () => {
    const author = await own("insert into public.autokit_tistory_authors (user_id, name) values ($1, '관리자') returning id", [admin]);
    const post = await own("insert into public.autokit_tistory_posts (title, author_id) values ('글', $1) returning id", [author]); // user_id 기본값 = 로그인 회원
    const mine = await own("insert into public.autokit_tistory_categories (name, slug) values ('내 것', 'mine') returning id", []);
    await own("insert into public.autokit_tistory_post_categories (post_id, category_id) values ($1, $2) returning post_id as id", [post, mine]);
    await expect(asUser(db, member, (tx) => tx.query("insert into public.autokit_tistory_categories (user_id, name, slug) values ($1, 'x', 'x')", [member]))).rejects.toThrow(/row-level security/);
    await expect(asUser(db, null, (tx) => tx.query("select * from public.autokit_tistory_posts"))).rejects.toThrow();
    expect((await asUser(db, admin2, (tx) => tx.query("select id from public.autokit_tistory_posts"))).rows).toHaveLength(0);
    const theirs = (await asUser(db, admin2, (tx) => tx.query<{ id: number }>("insert into public.autokit_tistory_categories (name, slug) values ('남의 것', 'theirs') returning id"))).rows[0]!.id;
    await expect(own("insert into public.autokit_tistory_post_categories (post_id, category_id) values ($1, $2) returning post_id as id", [post, theirs])).rejects.toThrow();
  });

  it("연결 코드 주인의 보낸 글만 가져가고, 옛 확장에는 자동 발행 원고를 주지 않는다", async () => {
    await own("insert into public.autokit_tistory_extension_tokens (user_id, token_hash) values ($1, encode(sha256(convert_to($2, 'UTF8')), 'hex'))", [admin, TOKEN]);
    const author = await own("select id from public.autokit_tistory_authors limit 1", []);
    const plain = await own("insert into public.autokit_tistory_posts (title, author_id, extension_handoff_at) values ('일반', $1, now() - interval '1 minute') returning id", [author]);
    const autoPost = await own("insert into public.autokit_tistory_posts (title, author_id, extension_handoff_at, tistory_publish) values ('자동', $1, now(), $2) returning id", [author, auto("queued")]);
    await own("insert into public.autokit_tistory_posts (title, author_id, extension_handoff_at) values ('오래됨', $1, now() - interval '31 minutes') returning id", [author]);
    expect(await anon("public.autokit_tistory_ext_claim($1, true)", ["pat_" + "8".repeat(64)])).toBeNull();
    expect(await anon("public.autokit_tistory_ext_me($1)", [TOKEN])).toBe("ak-admin@example.com");
    const first = (await anon("public.autokit_tistory_ext_claim($1, false)", [TOKEN])) as { post: { id: number } };
    expect(first.post.id).toBe(plain);
    expect(await anon("public.autokit_tistory_ext_claim($1, false)", [TOKEN])).toEqual({ post: null });
    const second = (await anon("public.autokit_tistory_ext_claim($1, true)", [TOKEN])) as { post: { id: number; runId: string; publish: { automation: { state: string } } } };
    expect([second.post.id, second.post.publish.automation.state]).toEqual([autoPost, "queued"]);

    const report = (status: string, run = second.post.runId) => anon("public.autokit_tistory_ext_report($1, $2, $3, $4)", [TOKEN, autoPost, run, status]);
    expect(await report("completed", "00000000-0000-0000-0000-000000000000")).toBe("superseded");
    expect(await report("completed")).toBe("ok");
    expect(await report("alive")).toBe("ok");

    // 자동 발행: 같은 실행·읽은 상태 그대로일 때만 바뀐다
    const publication = (prev: string, next: object, run = second.post.runId) =>
      anon("public.autokit_tistory_ext_publication($1, $2, $3, $4, $5)", [TOKEN, autoPost, run, prev, JSON.stringify(next)]);
    expect(await publication("queued", { mode: "auto", state: "publishing" }, "00000000-0000-0000-0000-000000000000")).toBe(false);
    expect(await publication("queued", { mode: "off", state: "publishing" })).toBe(false);
    expect(await publication("queued", { mode: "auto", state: "publishing" })).toBe(true);
    expect(await publication("queued", { mode: "auto", state: "failed" })).toBe(false); // 이미 바뀜
    const read = (await anon("public.autokit_tistory_ext_post($1, $2)", [TOKEN, autoPost])) as { post: { tistory_publish: { timing: string; automation: { state: string } } } };
    expect([read.post.tistory_publish.timing, read.post.tistory_publish.automation.state]).toEqual(["now", "publishing"]);
    expect(await report("failed")).toBe("auto"); // 발행 시작 뒤 입력 결과는 발행 기록으로만

    expect(await anon("public.autokit_tistory_ext_post($1, $2)", [TOKEN, 999999])).toEqual({ post: null });
    await own("update public.autokit_tistory_extension_tokens set revoked_at = now() where user_id = $1 returning 1 as id", [admin]);
    expect(await anon("public.autokit_tistory_ext_post($1, $2)", [TOKEN, autoPost])).toBeNull();
  });
});

describe("워드프레스·구글 블로그(AUTOKIT-WP-01)", () => {
  const q = (uid: string | null, sql: string, args: unknown[] = []) => asUser(db, uid, (tx) => tx.query<Record<string, unknown>>(sql, args)).then((x) => x.rows);
  const addPost = (uid: string, extra = "", vals = "") =>
    q(uid, `insert into public.autokit_wp_posts (user_id, platform, title${extra}) values ($1, 'wordpress', '글'${vals}) returning id`, [uid]).then((r) => r[0]!.id as string);
  const addMaterial = (uid: string) =>
    q(uid, "insert into public.autokit_wp_materials (user_id, source_slug, candidate) values ($1, 'wp-blogger-auto', '{\"title\":\"t\"}') returning id, updated_at", [uid]).then((r) => r[0]!);

  it("관리자는 본인 연결·원고·글감·분류만 쓰고 보며, 비관리자·비로그인은 막힌다", async () => {
    await q(admin, "insert into public.autokit_wp_accounts (user_id, platform, external_id, access_token) values ($1, 'wordpress', 'https://a.example#1', 'v1.암호문')", [admin]);
    await addPost(admin);
    await addMaterial(admin);
    await q(admin, "insert into public.autokit_wp_categories (user_id, id, name) values ($1, 'c1', '분류')", [admin]);
    for (const t of ["autokit_wp_accounts", "autokit_wp_posts", "autokit_wp_materials", "autokit_wp_categories"]) {
      expect((await q(admin, `select 1 from public.${t}`)).length, t).toBe(1);
      expect((await q(admin2, `select 1 from public.${t}`)).length, t).toBe(0);
      await expect(q(null, `select 1 from public.${t}`), t).rejects.toThrow();
    }
    await expect(addPost(member)).rejects.toThrow();
    await expect(q(admin2, "insert into public.autokit_wp_posts (user_id, platform) values ($1, 'wordpress')", [admin])).rejects.toThrow(/row-level security/);
  });

  it("글감 일괄 수정은 본인 것·같은 저장 버전일 때만, 다르면 전체 취소", async () => {
    const m = await addMaterial(admin);
    const change = (rev: unknown) => JSON.stringify([{ id: m.id, revision: rev, fields: { title: "새 제목" } }]);
    await expect(q(admin2, "select public.autokit_wp_edit_materials($1, $2)", [admin, change(m.updated_at)])).rejects.toThrow(/invalid_changes/);
    await expect(q(admin, "select public.autokit_wp_edit_materials($1, $2)", [admin, change("2000-01-01T00:00:00Z")])).rejects.toThrow(/source_conflict/);
    await q(admin, "select public.autokit_wp_edit_materials($1, $2)", [admin, change(m.updated_at)]);
    expect((await q(admin, "select candidate->>'title' as t from public.autokit_wp_materials where id = $1", [m.id]))[0]).toEqual({ t: "새 제목" });
    await expect(q(member, "select public.autokit_wp_edit_materials($1, '[]')", [member])).resolves.toBeDefined(); // 빈 목록은 할 일 없음(표는 RLS 가 막는다)
  });

  it("자동 정리는 본인의 만료된 Blogger 원고·공용 글감만 지우고 워드프레스 원고는 보존한다", async () => {
    const expiredPost = async (owner: string, platform: "wordpress" | "blogger", status: "draft" | "published" | "scheduled", path: string) =>
      (await q(owner, `insert into public.autokit_wp_posts
        (user_id, platform, status, expires_at, keep_images, image_expires_at, scheduled_at, images)
        values ($1, $2, $3, now() - interval '1 day', $3 = 'published', now() - interval '1 day',
          case when $3 = 'scheduled' then now() + interval '1 day' end, $4::jsonb) returning id`,
      [owner, platform, status, JSON.stringify([{ path }])]))[0]!.id;
    const bloggerDraft = await expiredPost(admin, "blogger", "draft", "blogger/draft.png");
    const bloggerPublished = await expiredPost(admin, "blogger", "published", "blogger/published.png");
    const kept = [
      await expiredPost(admin, "wordpress", "draft", "wp/draft.png"),
      await expiredPost(admin, "wordpress", "published", "wp/published.png"),
      await expiredPost(admin, "blogger", "scheduled", "blogger/scheduled.png"),
      await expiredPost(admin2, "blogger", "draft", "other/draft.png"),
    ];
    const material = async (uid: string) => (await q(uid, `insert into public.autokit_wp_materials
      (user_id, source_slug, candidate, created_at, expires_at)
      values ($1, 'wp-blogger-auto', '{}', now() - interval '30 days', now() - interval '1 day') returning id`, [uid]))[0]!.id;
    const expiredMaterial = await material(admin);
    const othersMaterial = await material(admin2);
    expect(await q(admin, "select image_path from public.autokit_wp_cleanup() order by image_path")).toEqual([
      { image_path: "blogger/draft.png" }, { image_path: "blogger/published.png" },
    ]);
    const left = (await db.query<{ id: string }>("select id from public.autokit_wp_posts where id = any($1)", [[...kept, bloggerDraft, bloggerPublished]])).rows.map((r) => r.id);
    expect(left.sort()).toEqual(kept.sort());
    const materialLeft = await db.query<{ id: string }>("select id from public.autokit_wp_materials where id = any($1)", [[expiredMaterial, othersMaterial]]);
    expect(materialLeft.rows).toEqual([{ id: othersMaterial }]);
    expect(await q(member, "select image_path from public.autokit_wp_cleanup()")).toEqual([]);
    await expect(q(null, "select public.autokit_wp_cleanup()")).rejects.toThrow();
  });

  it("원고 이미지는 관리자 본인 폴더에만 올린다", async () => {
    const put = (uid: string, name: string) => q(uid, "insert into storage.objects (bucket_id, name) values ('autokit-wp-images', $1)", [name]);
    await put(admin, `${admin}/post/a.png`);
    await expect(put(admin, `${admin2}/post/a.png`)).rejects.toThrow();
    await expect(put(member, `${member}/post/a.png`)).rejects.toThrow();
  });
});

describe("카드뉴스 스튜디오(AUTOKIT-CARDNEWS-01)", () => {
  const q = (uid: string | null, sql: string, args: unknown[] = []) => asUser(db, uid, (tx) => tx.query<Record<string, unknown>>(sql, args)).then((x) => x.rows);
  const TABLES = ["autokit_cardnews_projects", "autokit_cardnews_templates", "autokit_cardnews_watch_accounts"];
  const addAll = async (uid: string) => {
    await q(uid, "insert into public.autokit_cardnews_projects (user_id, title, data) values ($1, '카드', '{\"pages\":[]}')", [uid]);
    await q(uid, "insert into public.autokit_cardnews_templates (user_id, name, style) values ($1, '내 템플릿', '{}')", [uid]);
    await q(uid, "insert into public.autokit_cardnews_watch_accounts (user_id, handle) values ($1, 'some.account')", [uid]);
  };

  it("관리자는 본인 프로젝트·템플릿·즐겨찾기만 쓰고 보며, 다른 관리자 것은 안 보이고 비관리자·비로그인은 막힌다", async () => {
    await addAll(admin);
    for (const t of TABLES) {
      expect((await q(admin, `select 1 from public.${t}`)).length, t).toBe(1);
      expect((await q(admin2, `select 1 from public.${t}`)).length, t).toBe(0);
      expect((await q(member, `select 1 from public.${t}`)).length, t).toBe(0);
      await expect(q(null, `select 1 from public.${t}`), t).rejects.toThrow();
      expect((await q(admin2, `update public.${t} set user_id = user_id returning 1`)).length, t).toBe(0);
      expect((await q(admin2, `delete from public.${t} returning 1`)).length, t).toBe(0);
    }
    await expect(addAll(member)).rejects.toThrow();
    await expect(q(admin2, "insert into public.autokit_cardnews_projects (user_id) values ($1)", [admin])).rejects.toThrow(/row-level security/);
    await expect(q(admin, "insert into public.autokit_cardnews_watch_accounts (user_id, handle) values ($1, 'Bad Name')", [admin])).rejects.toThrow();
  });

  it("배경 이미지는 관리자 본인 폴더에만 올리고, 공개 버킷이다", async () => {
    const put = (uid: string, name: string) => q(uid, "insert into storage.objects (bucket_id, name) values ('autokit-cardnews-images', $1)", [name]);
    await put(admin, `${admin}/a.webp`);
    await expect(put(admin, `${admin2}/a.webp`)).rejects.toThrow();
    await expect(put(member, `${member}/a.webp`)).rejects.toThrow();
    await expect(put(null as unknown as string, `${admin}/b.webp`)).rejects.toThrow();
    expect((await q(admin2, "select 1 from storage.objects where bucket_id = 'autokit-cardnews-images'")).length).toBe(0);
    expect((await db.query("select public from storage.buckets where id = 'autokit-cardnews-images'")).rows).toEqual([{ public: true }]);
  });

  it("인스타 글은 본인 카드뉴스 프로젝트에만 이어지고, 프로젝트를 지우면 글은 남고 연결만 비워진다(AUTOKIT-CARDNEWS-03)", async () => {
    const project = async (uid: string) => (await q(uid, "insert into public.autokit_cardnews_projects (user_id) values ($1) returning id", [uid]))[0]!.id as string;
    const post = (uid: string, pid: string) =>
      q(uid, "insert into public.autokit_insta_posts (user_id, post_type, caption, cardnews_project_id) values ($1, 'card_news', '연결', $2) returning id", [uid, pid]);
    const mine = await project(admin);
    const other = await project(admin2);
    const id = (await post(admin, mine))[0]!.id as string;
    await expect(post(admin, other)).rejects.toThrow(/foreign key/);
    expect(await q(admin, "update public.autokit_insta_posts set cardnews_project_id = $2 where id = $1 returning 1", [id, other]).catch((e: Error) => e.message)).toMatch(/foreign key/);
    await q(admin, "delete from public.autokit_cardnews_projects where id = $1", [mine]);
    expect(await q(admin, "select user_id, cardnews_project_id from public.autokit_insta_posts where id = $1", [id])).toEqual([{ user_id: admin, cardnews_project_id: null }]);
  });
});

describe("공용 키·연동(AUTOKIT-SHARED-KEYS-01, 주인님 결정 2026-12-14)", () => {
  const TOKEN = "ak_" + "f".repeat(64);
  const anon = (sql: string, args: unknown[]) => asUser(db, null, (tx) => tx.query<{ r: never }>(`select ${sql} as r`, args)).then((x) => x.rows[0]!.r as unknown);
  const rows = (uid: string, t: string) => asUser(db, uid, (tx) => tx.query(`select user_id from ${t}`)).then((x) => x.rows.length);

  it("다른 관리자가 저장한 키를 읽고, 비관리자는 못 읽는다", async () => {
    expect(await rows(admin2, "public.autokit_api_keys")).toBe(1); // 위에서 admin 이 저장한 gemini
    expect(await rows(member, "public.autokit_api_keys")).toBe(0);
    await expect(asUser(db, null, (tx) => tx.query("select 1 from public.autokit_api_keys"))).rejects.toThrow();
  });
  it("제공자마다 1줄: 다른 관리자는 한 문장 upsert 로 자기 이름으로 바꾸고, 남의 이름·비관리자는 거절되며 기존 줄은 남는다", async () => {
    // 앱 저장과 같은 문장(PostgREST upsert onConflict=provider)
    const upsert = (uid: string, owner: string, key: string) =>
      asUser(db, uid, (tx) => tx.query("insert into public.autokit_api_keys (user_id, provider, api_key) values ($1, 'gemini', $2) on conflict (provider) do update set user_id = excluded.user_id, api_key = excluded.api_key, updated_at = now()", [owner, key]));
    await expect(addKey(admin2)).rejects.toThrow(/duplicate key|unique/);
    const before = (await asUser(db, admin, (tx) => tx.query("select user_id, api_key from public.autokit_api_keys where provider = 'gemini'"))).rows;
    await expect(upsert(admin2, admin, "v1.남의이름")).rejects.toThrow();
    await expect(upsert(member, member, "v1.비관리자")).rejects.toThrow();
    expect((await asUser(db, admin, (tx) => tx.query("select user_id, api_key from public.autokit_api_keys where provider = 'gemini'"))).rows).toEqual(before);
    await upsert(admin2, admin2, "v1.새것");
    expect((await asUser(db, admin, (tx) => tx.query("select user_id, api_key from public.autokit_api_keys where provider = 'gemini'"))).rows).toEqual([{ user_id: admin2, api_key: "v1.새것" }]);
    await expect(asUser(db, member, (tx) => tx.query("delete from public.autokit_api_keys returning 1"))).resolves.toMatchObject({ rows: [] });
  });
  it("쓰레드·인스타·NewsBlur 연동은 1줄이고 모든 관리자가 본다", async () => {
    await asUser(db, admin, async (tx) => {
      await tx.query("insert into public.autokit_threads_accounts (user_id, threads_user_id, access_token) values ($1, 't-1', 'v1.토큰')", [admin]);
      await tx.query("insert into public.autokit_insta_accounts (user_id, ig_user_id, access_token, auth_method) values ($1, 'ig-1', 'v1.토큰', 'instagram_login')", [admin]);
      await tx.query("insert into public.autokit_newsblur_accounts (user_id, username, password) values ($1, 'nb', 'v1.비번')", [admin]);
    });
    for (const t of ["public.autokit_threads_accounts", "public.autokit_insta_accounts", "public.autokit_newsblur_accounts"]) {
      expect(await rows(admin2, t)).toBe(1);
      expect(await rows(member, t)).toBe(0);
    }
    await expect(asUser(db, admin2, (tx) => tx.query("insert into public.autokit_threads_accounts (user_id, threads_user_id, access_token) values ($1, 't-2', 'v1.x')", [admin2]))).rejects.toThrow(/duplicate key|unique/);
  });
  it("예약 실행은 자기 글만 가져가되 공용 연동과 공용 cron 키(주인 id 포함)를 받는다", async () => {
    await asUser(db, admin2, (tx) => tx.query("insert into public.autokit_api_keys (user_id, provider, api_key) values ($1, 'cronjob_org_api_key', 'v1.크론')", [admin2]));
    await db.query("insert into public.autokit_member_scheduler (user_id, program, token_hash, active) values ($1, 'threads', encode(sha256(convert_to($2, 'UTF8')), 'hex'), true)", [admin2, TOKEN]);
    const c = (await anon("public.autokit_threads_claim($1)", [TOKEN])) as { userId: string; cronKey: string; cronKeyOwner: string; account: { user_id: string; threads_user_id: string } };
    expect([c.userId, c.cronKey, c.cronKeyOwner, c.account.user_id, c.account.threads_user_id]).toEqual([admin2, "v1.크론", admin2, admin, "t-1"]);
  });
  it("연동 3종은 한 문장 upsert(onConflict=shared)로 다른 관리자 이름으로 바뀌고, 비관리자·남의 이름은 거절되며 기존 줄은 남는다", async () => {
    const cases = [
      ["public.autokit_threads_accounts", "threads_user_id, access_token", "'t-2', 'v1.새토큰'", "threads_user_id = excluded.threads_user_id, access_token = excluded.access_token"],
      ["public.autokit_insta_accounts", "ig_user_id, access_token, auth_method", "'ig-2', 'v1.새토큰', 'instagram_login'", "ig_user_id = excluded.ig_user_id, access_token = excluded.access_token"],
      ["public.autokit_newsblur_accounts", "username, password", "'nb2', 'v1.새비번'", "username = excluded.username, password = excluded.password"],
    ] as const;
    for (const [t, cols, vals, set] of cases) {
      const upsert = (uid: string, owner: string) =>
        asUser(db, uid, (tx) => tx.query(`insert into ${t} (user_id, ${cols}) values ($1, ${vals}) on conflict (shared) do update set user_id = excluded.user_id, ${set}`, [owner]));
      const all = () => asUser(db, admin, (tx) => tx.query<{ user_id: string }>(`select * from ${t}`)).then((x) => x.rows);
      const before = await all();
      await expect(upsert(admin2, admin)).rejects.toThrow();
      await expect(upsert(member, member)).rejects.toThrow();
      expect(await all()).toEqual(before);
      await upsert(admin2, admin2);
      const after = await all();
      expect(after.length).toBe(1);
      expect(after[0]!.user_id).toBe(admin2);
    }
    await expect(db.query("insert into public.autokit_newsblur_accounts (user_id, username, password, shared) values ($1, 'x', 'v1.x', false)", [member])).rejects.toThrow(/check/);
  });
});
