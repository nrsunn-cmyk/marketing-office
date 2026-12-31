import { beforeEach, describe, expect, it, vi } from "vitest";
import * as insta from "@/features/autokit/insta/lib/actions/posts";
import * as threads from "@/features/autokit/threads/lib/actions/posts";
import { POST_CHANGED } from "./publishStatus";

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  sent: 0,
  /** n번째 읽기·쓰기가 끝난 직후 한 번 끼어드는 동작 */
  between: null as null | { after: number; run: () => Promise<unknown> },
  ops: 0,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`이동 ${to}`); } }));
vi.mock("@/features/autokit/shared/access", () => ({ requireProgramAccess: async () => ({ id: "u" }) }));
vi.mock("@/features/autokit/shared/scheduler", () => ({ scheduleBlockReason: async () => null, ensureSchedulerRunning: async () => undefined }));
vi.mock("@/features/autokit/insta/lib/instagram/memberAccount", () => ({ getInstaAccountForUser: async () => ({ auth_method: "instagram_login" }) }));
vi.mock("@/features/autokit/threads/lib/threads/memberAccount", () => ({ getThreadsAccountForUser: async () => ({}) }));
vi.mock("@/features/autokit/insta/lib/instagram/client", () => ({ graphBaseFor: () => "", publishInstagramPost: async () => (h.sent++, { mediaId: "m", permalink: null }) }));
vi.mock("@/features/autokit/threads/lib/threads/client", () => ({ publishThreadsPost: async () => (h.sent++, { threadsPostId: "t" }) }));
/** 글 한 줄짜리 가짜 DB. 고칠 때마다 updated_at이 바뀐다(실제 트리거와 같음) */
vi.mock("@/features/autokit/shared/supabase", () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table.endsWith("slides")) return { select: () => ({ eq: () => ({ order: async () => ({ data: [{ image_url: "https://example.test/a.jpg" }], error: null }) }) }) };
      let patch: Record<string, unknown> | null = null;
      const where: [string, unknown][] = [];
      const run = async () => {
        const hit = where.every(([k, v]) => h.row[k] === v);
        if (hit && patch) h.row = { ...h.row, ...patch, updated_at: `${h.row.updated_at}+` };
        const data = hit ? { ...h.row } : null;
        h.ops++;
        if (h.between && h.ops === h.between.after) {
          const { run: other } = h.between;
          h.between = null;
          await other();
        }
        return { data, error: null };
      };
      const q = {
        select: () => q, update: (p: Record<string, unknown>) => ((patch = p), q), eq: (k: string, v: unknown) => (where.push([k, v]), q),
        single: run, maybeSingle: run, then: (ok: (v: unknown) => unknown) => run().then(ok),
      };
      return q;
    },
  }),
}));

const form = (v: Record<string, string>) => Object.entries(v).reduce((f, [k, x]) => (f.set(k, x), f), new FormData());
const later = () => new Date(Date.now() + 3_600_000).toISOString();

describe.each([
  { name: "인스타", actions: insta, text: { caption: "고친 글", postType: "feed" } as Record<string, string> },
  { name: "쓰레드", actions: threads, text: { content: "고친 글" } as Record<string, string> },
])("$name 저장과 게시가 겹칠 때", ({ actions, text }) => {
  const save = (publishMode: string) => actions.updatePostAction("p", {}, form({ ...text, publishMode, scheduledAt: publishMode === "schedule" ? later() : "" })).catch((e: Error) => ({ moved: e.message }));
  const publishNow = () => actions.publishNowAction(form({ postId: "p" })).catch(() => undefined);
  beforeEach(() => {
    Object.assign(h, { sent: 0, ops: 0, between: null });
    h.row = { id: "p", user_id: "u", status: "draft", updated_at: "t", content: "원래 글", caption: "원래 글", hashtags: [], image_url: null } satisfies Row;
  });

  it.each(["draft", "now", "schedule"])("저장(%s)이 읽은 뒤 게시가 시작되면 덮어쓰지 않고 알린다", async (mode) => {
    h.between = { after: 1, run: publishNow };
    expect(await save(mode)).toEqual({ error: POST_CHANGED });
    expect(h.sent).toBe(1);
    expect(h.row).toMatchObject({ status: "published" });
    await publishNow();
    expect(h.sent).toBe(1);
  });
  it("저장과 예약 전환 사이에 게시돼도 예약으로 되돌리지 않는다", async () => {
    h.between = { after: 2, run: publishNow };
    await save("schedule");
    // 쓰레드는 한 번에 예약까지 저장한다. 어느 쪽이든 한 번만 올라가고 게시 완료로 남는다
    expect(h.sent).toBe(1);
    expect(h.row).toMatchObject({ status: "published" });
  });
  it("겹치지 않으면 저장·예약·즉시 게시가 그대로 된다", async () => {
    expect(await save("draft")).toHaveProperty("moved");
    expect(h.row).toMatchObject({ status: "draft" });
    await save("schedule");
    expect(h.row).toMatchObject({ status: "scheduled" });
    await save("now");
    expect(h.row).toMatchObject({ status: "published" });
    expect(h.sent).toBe(1);
  });
});
