import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publishInstagramPost } from "@/features/autokit/insta/lib/instagram/publish";
import { publishPost } from "@/features/autokit/insta/lib/posts/publish-core";
import { publishThreadsPost } from "@/features/autokit/threads/lib/threads/client";
import { maxDuration as instaMax } from "@/app/api/autokit/insta/dispatch/route";
import { maxDuration as threadsMax } from "@/app/api/autokit/threads/dispatch/route";
import { PUBLISH_STUCK_THRESHOLD_MS } from "./publishStatus";
import { PUBLISH_UNCERTAIN } from "./sns-publish";

const db = vi.hoisted(() => ({ row: { status: "draft", updated_at: "t0" } as Record<string, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@/features/autokit/insta/lib/instagram/memberAccount", () => ({
  getInstaAccountForUser: async () => ({ auth_method: "instagram_login", access_token: "fixture", ig_user_id: "owner" }),
}));
/** 글 한 줄짜리 가짜 DB. 조건이 맞을 때만 고치고 그때마다 updated_at이 바뀐다(실제 트리거와 같음) */
vi.mock("@/features/autokit/shared/supabase", () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table.endsWith("slides")) return { select: () => ({ eq: () => ({ order: async () => ({ data: [{ image_url: "https://example.test/a.jpg" }], error: null }) }) }) };
      return {
        update: (patch: Record<string, unknown>) => {
          const where: [string, unknown][] = [];
          const run = async () => {
            if (where.some(([k, v]) => k in db.row && db.row[k] !== v)) return { data: null, error: null };
            db.row = { ...db.row, ...patch, updated_at: `${db.row.updated_at}+` };
            return { data: { caption: "글", hashtags: [] }, error: null };
          };
          const q = { eq: (k: string, v: unknown) => (where.push([k, v]), q), select: () => q, single: run, maybeSingle: run, then: (ok: (v: unknown) => unknown) => run().then(ok) };
          return q;
        },
      };
    },
  }),
}));

type Reply = Response | Error;
const api = (message: string, status = 400) => Response.json({ error: { message } }, { status });
const lost = () => new TypeError("fetch failed");
let calls: string[] = [];
/** 주소 끝 이름별로 답을 순서대로 준다. 마지막 답은 되풀이한다 */
function stub(replies: Record<string, Reply[]>) {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    expect(init?.signal).toBeInstanceOf(AbortSignal); // 모든 호출에 시간제한
    const name = new URL(url).pathname.split("/").pop()!;
    calls.push(name);
    const list = replies[name]!;
    const r = list.length > 1 ? list.shift()! : list[0]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }));
}
const count = (name: string) => calls.filter((c) => c === name).length;

const insta = () => publishInstagramPost({ graphBase: "https://example.test", accessToken: "fixture", igUserId: "owner", imageUrl: "https://example.test/a.jpg", caption: "글" });
const threads = () => publishThreadsPost({ accessToken: "fixture", threadsUserId: "owner", text: "글" });
const id = (v: string) => Response.json({ id: v });
const ready = Response.json({ status_code: "FINISHED", status: "FINISHED" });
const done = Response.json({ status_code: "PUBLISHED", status: "PUBLISHED" });

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
async function settle<T>(p: Promise<T>): Promise<T> {
  p.catch(() => undefined);
  await vi.runAllTimersAsync();
  return p;
}

describe.each([
  { name: "인스타", run: insta as () => Promise<unknown>, make: "media", publish: "media_publish", unknownId: { mediaId: null, permalink: null }, noLink: { mediaId: "posted", permalink: null }, before: [ready] },
  { name: "쓰레드", run: threads as () => Promise<unknown>, make: "threads", publish: "threads_publish", unknownId: { threadsPostId: null, permalink: undefined }, noLink: { threadsPostId: "posted", permalink: undefined }, before: [] as Response[] },
])("$name 게시 결과", ({ run, make, publish, unknownId, noLink, before }) => {
  it("올라간 뒤 글 주소를 못 읽어도 성공이다", async () => {
    for (const bad of [lost(), api("permalink error")]) {
      stub({ [make]: [id("box")], box: [ready], [publish]: [id("posted")], posted: [bad] });
      expect(await settle(run())).toEqual(noLink);
    }
  });
  it("응답이 끊겼지만 이미 올라갔으면 성공이고 다시 보내지 않는다", async () => {
    stub({ [make]: [id("box")], box: [...before, done], [publish]: [lost()] });
    expect(await settle(run())).toEqual(unknownId);
    expect(count(publish)).toBe(1);
  });
  it("올라갔는지 알 수 없으면 다시 보내지 않고 먼저 확인하라고 알린다", async () => {
    for (const state of [ready, lost()]) {
      stub({ [make]: [id("box")], box: [...before, state], [publish]: [lost()] });
      await expect(settle(run())).rejects.toThrow(PUBLISH_UNCERTAIN);
      expect(count(publish)).toBe(1);
    }
  });
  it("Meta의 일시적 Timeout은 아직 안 올라간 것을 확인하고 다시 보낸다", async () => {
    stub({ [make]: [id("box")], box: [ready], [publish]: [api("Timeout"), id("posted")], posted: [Response.json({ permalink: "https://example.test/p" })] });
    expect(await settle(run())).toMatchObject({ permalink: "https://example.test/p" });
    expect(count(publish)).toBe(2);
    stub({ [make]: [id("box")], box: [ready], [publish]: [api("Timeout")] });
    await expect(settle(run())).rejects.toThrow(PUBLISH_UNCERTAIN);
    expect(count(publish)).toBe(3);
  });
  it("Meta가 거절하면 그 사유를 그대로 보여 준다", async () => {
    stub({ [make]: [id("box")], box: [ready], [publish]: [api("user needs to complete a checkpoint")] });
    await expect(settle(run())).rejects.toThrow("needs to complete a checkpoint");
    expect(count(publish)).toBe(1);
  });
});

it("인스타 「지금 게시」를 동시에 두 번 눌러도 한 번만 올린다", async () => {
  stub({ media: [id("box")], box: [ready], media_publish: [id("posted")], posted: [Response.json({ permalink: "https://example.test/p" })] });
  const seen = { status: "draft", updated_at: "t0" };
  await settle(Promise.all([publishPost("u", "p", seen), publishPost("u", "p", seen)]));
  expect(count("media_publish")).toBe(1);
  expect(db.row).toMatchObject({ status: "published", ig_media_id: "posted" });
});

it("멈춤 판정은 게시 함수의 최대 실행 시간보다 길다", () => {
  expect(PUBLISH_STUCK_THRESHOLD_MS).toBeGreaterThan(Math.max(instaMax, threadsMax) * 1000);
});
