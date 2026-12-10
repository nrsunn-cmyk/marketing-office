import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ASSET-LIB-02 서버 단위 시험(합성 데이터): 자료실 목록(분류·정렬·휴지통·썸네일)과 이름 바꾸기·휴지통·영구 삭제.
 * DB 는 흉내 — 거르기·정렬·범위 호출을 기록한다. 실제 규칙(권한·휴지통 칸 보호)은 tests/db/asset-library-v2.test.ts 몫.
 */
type R = Record<string, unknown>;
const S = vi.hoisted(() => ({
  rows: [] as R[],
  calls: [] as string[],
  rpcError: null as { code: string; message: string } | null,
  removeError: null as { message: string } | null,
  left: [] as string[],
  afterCalls: 0,
  waited: [] as Array<Promise<unknown>>,
  signHang: false,
  clientOpts: [] as Array<{ snapshot?: boolean; timeoutMs?: number }>,
}));
vi.mock("server-only", () => ({}));
// after: 렌더 중 등록하면 같은 요청의 다른 cookies() 가 막힌다(TS-01). 불리면 세어 두고 던진다
vi.mock("next/server", async (orig) => ({
  ...(await orig<object>()),
  after: () => {
    S.afterCalls++;
    throw new Error("렌더 중 after 금지");
  },
}));
// waitUntil: Vercel 처럼 맡긴 Promise 를 모아 둔다
vi.mock("@vercel/functions", () => ({ waitUntil: (p: Promise<unknown>) => void S.waited.push(p) }));
vi.mock("@/server/auth/session", () => ({ requireWorkspace: async () => ({ workspace: { id: "w1" }, user: { userId: "me" } }) }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async (opts?: { snapshot?: boolean; timeoutMs?: number }) => (S.clientOpts.push(opts ?? {}), {
    from(table: string) {
      const f: Array<(r: R) => boolean> = [];
      let head = false;
      let single = false;
      let from = 0;
      let to = Infinity;
      const chain: R = {};
      const log = (s: string) => S.calls.push(`${table}.${s}`);
      chain.select = (_c: string, o?: { head?: boolean }) => ((head = !!o?.head), chain);
      chain.eq = (k: string, v: unknown) => (log(`eq:${k}=${v}`), f.push((r) => r[k] === v), chain);
      chain.is = (k: string, v: unknown) => (log(`is:${k}`), f.push((r) => (r[k] ?? null) === v), chain);
      chain.not = (k: string, _op: string, v: unknown) => (log(`not:${k}`), f.push((r) => (r[k] ?? null) !== v), chain);
      chain.lt = (k: string, v: string) => (log(`lt:${k}`), f.push((r) => String(r[k] ?? "") < v), chain);
      chain.ilike = (k: string, v: string) => (log(`ilike:${k}=${v}`), chain);
      chain.or = (e: string) => (log(`or:${e}`), chain);
      chain.order = (k: string, o: { ascending: boolean }) => (log(`order:${k}:${o.ascending ? "asc" : "desc"}`), chain);
      chain.limit = (n: number) => ((to = n - 1), chain);
      chain.range = (a: number, b: number) => (log(`range:${a}-${b}`), (from = a), (to = b), chain);
      chain.maybeSingle = () => ((single = true), chain);
      chain.then = (res: (v: unknown) => unknown) => {
        const rows = S.rows.filter((r) => f.every((p) => p(r)));
        if (head) return res({ data: null, count: rows.length, error: null });
        if (single) return res({ data: rows[0] ?? null, error: null });
        return res({ data: rows.slice(from, to + 1), error: null });
      };
      return chain;
    },
    storage: {
      from: () => ({
        createSignedUrls: async (keys: string[]) => {
          S.calls.push(`sign:${keys.join(",")}`);
          // 멈춘 저장소: 시간 제한이 걸린 클라이언트만 끊겨 돌아온다(진짜 timeoutFetch 는 별도 시험)
          if (S.signHang) return opts?.timeoutMs ? { data: null, error: { message: "aborted" } } : new Promise<never>(() => {});
          return { data: keys.map((k) => ({ path: k, signedUrl: `https://s/${k}`, error: null })), error: null };
        },
        remove: async (keys: string[]) => (S.calls.push(`remove:${keys.join(",")}`), { data: [], error: S.removeError }),
      }),
    },
    rpc: async (name: string, args: R) => {
      S.calls.push(`rpc:${name}:${JSON.stringify(args)}`);
      return S.rpcError ? { data: null, error: S.rpcError } : { data: name === "rename_source_asset" ? "새 이름.pdf" : name === "list_purged_source_files" ? S.left : null, error: null };
    },
  }),
}));

import { purgeAsset, purgeExpiredTrash, renameAsset, trashAsset } from "@/features/assets/server";
import { getLibraryUsage, listLibrary } from "@/features/library/server";

const ID = "10000000-0000-4000-8000-000000000001";
const asset = (n: number, o: R = {}): R => ({
  id: `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`, workspace_id: "w1", kind: "file", display_name: `자료${n}`,
  mime: "application/pdf", bytes: 100, upload_status: "stored", extraction_status: "uploaded", created_at: `2026-12-0${n}T00:00:00Z`,
  client_id: null, project_id: null, category: "document", deleted_at: null, purged_at: null, object_key: `w1/${n}/original.pdf`,
  clients: null, projects: null, ...o,
});

beforeEach(() => {
  S.rows = [];
  S.calls = [];
  S.rpcError = null;
  S.left = [];
  S.removeError = null;
  S.afterCalls = 0;
  S.waited = [];
  S.signHang = false;
  S.clientOpts = [];
});

describe("자료실 목록", () => {
  it("기본: 영구 삭제·휴지통 숨김, 최신순 이어 보기, 썸네일은 이미지·PDF 저장 완료만", async () => {
    S.rows = [
      asset(1, { category: "image", mime: "image/png", object_key: "w1/1/original.png" }),
      asset(2),
      asset(3, { kind: "text", category: "document", mime: null, object_key: null }),
      asset(4, { category: "file", mime: "application/zip", object_key: "w1/4/original.zip" }),
      asset(5, { deleted_at: "2026-12-08T00:00:00Z" }),
      asset(6, { deleted_at: "2026-11-01T00:00:00Z", purged_at: "2026-12-01T00:00:00Z" }),
      asset(7, { category: "video", mime: "video/mp4", upload_status: "pending", object_key: "w1/7/original.mp4" }),
    ];
    const r = await listLibrary();
    expect(r.items.map((i) => i.display_name).sort()).toEqual(["자료1", "자료2", "자료3", "자료4", "자료7"]);
    expect(Object.fromEntries(r.items.map((i) => [i.display_name, i.thumb_url]))).toEqual({
      자료1: "https://s/w1/1/original.png", 자료2: "https://s/w1/2/original.pdf", 자료3: null, 자료4: null, 자료7: null,
    });
    expect(r.items[0]).not.toHaveProperty("object_key");
    expect(r.nextPage).toBeNull();
    expect(S.calls).toContain("source_assets.order:created_at:desc");
  });

  it("저장소가 멈춰도 썸네일 서명은 4초 제한 클라이언트로 끊고 썸네일 없이 목록을 보여 준다(TS-02)", async () => {
    S.signHang = true;
    S.rows = [asset(1, { category: "image", mime: "image/png", object_key: "w1/1/original.png" }), asset(2)];
    const r = await listLibrary();
    expect(r.items.map((i) => i.thumb_url)).toEqual([null, null]);
    expect(S.clientOpts).toContainEqual({ timeoutMs: 4000 });
    expect(S.clientOpts).toContainEqual({ snapshot: true, timeoutMs: 10_000 });
  });

  it("휴지통 보기·분류·검색 조건이 함께 걸린다", async () => {
    S.rows = [asset(1, { deleted_at: "2026-12-08T00:00:00Z" }), asset(2), asset(3, { deleted_at: "2026-12-08T00:00:00Z", category: "image" })];
    const r = await listLibrary({ trash: true, category: "document", q: "자료" });
    expect(r.items.map((i) => i.display_name)).toEqual(["자료1"]);
    expect(r.items[0].deleted_at).toBe("2026-12-08T00:00:00Z");
    expect(S.calls).toEqual(expect.arrayContaining(["source_assets.not:deleted_at", "source_assets.eq:category=document", "source_assets.ilike:display_name=%자료%"]));
  });

  it("이름·크기·분류·오래된 순은 쪽 번호로 읽고 다음 쪽을 알려 준다", async () => {
    S.rows = Array.from({ length: 51 }, (_, i) => asset(1, { id: `id-${i}` }));
    const r = await listLibrary({ sort: "name" });
    expect(S.calls).toContain("source_assets.order:display_name:asc");
    expect(S.calls).toContain("source_assets.range:0-50");
    expect(r.items).toHaveLength(50);
    expect(r.nextPage).toBe(2);
    expect(r.nextCursor).toBeNull();
    S.calls = [];
    await listLibrary({ sort: "size", page: 3 });
    expect(S.calls).toEqual(expect.arrayContaining(["source_assets.order:bytes:desc", "source_assets.range:100-150"]));
  });
});

describe("용량 막대", () => {
  it("파일만, 휴지통 포함, 영구 삭제 제외로 더하고 1000줄이 넘으면 이어 읽는다", async () => {
    S.rows = [
      ...Array.from({ length: 1001 }, (_, i) => asset(1, { id: `f-${i}`, bytes: 1000 })),
      asset(2, { bytes: 5000, deleted_at: "2026-12-08T00:00:00Z" }),
      asset(3, { bytes: 7000, deleted_at: "2026-11-01T00:00:00Z", purged_at: "2026-12-01T00:00:00Z" }),
      asset(4, { kind: "url", bytes: null, object_key: null }),
    ];
    expect(await getLibraryUsage()).toEqual({ usedBytes: 1001 * 1000 + 5000, limitBytes: 500 * 1024 * 1024 });
    expect(S.calls.filter((c) => c.startsWith("source_assets.range:"))).toEqual(["source_assets.range:0-999", "source_assets.range:1000-1999"]);
  });
});

describe("이름 바꾸기·휴지통·영구 삭제", () => {
  it("이름 바꾸기: 제어 문자를 빼고 RPC 로, 새 표시 이름을 돌려준다", async () => {
    expect(await renameAsset(ID, " 새\n이름 ")).toEqual({ ok: true, data: { displayName: "새 이름.pdf" } });
    expect(S.calls).toEqual([`rpc:rename_source_asset:${JSON.stringify({ p_id: ID, p_name: "새이름" })}`]);
    expect(await renameAsset("not-a-uuid", "x")).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("DB 의 한글 안내를 살린다(이미 휴지통), 모르는 오류는 일반 안내", async () => {
    S.rpcError = { code: "P0001", message: "INVALID_TRANSITION: 이미 휴지통에 있습니다" };
    expect(await trashAsset(ID)).toMatchObject({ ok: false, code: "INVALID_TRANSITION", message: "이미 휴지통에 있습니다" });
    S.rpcError = { code: "XX000", message: "boom" };
    expect(await trashAsset(ID)).toMatchObject({ ok: false, code: "ERROR" });
  });

  it("영구 삭제: 기록을 먼저 닫고 저장소 파일을 나중에 지운다", async () => {
    S.rows = [asset(1, { id: ID, deleted_at: "2026-12-01T00:00:00Z" })];
    expect(await purgeAsset(ID)).toEqual({ ok: true, data: null });
    const rest = S.calls.filter((c) => !c.startsWith("source_assets."));
    expect(rest).toEqual([`rpc:purge_source_asset:${JSON.stringify({ p_id: ID })}`, "remove:w1/1/original.pdf"]);
  });

  it("영구 삭제: 기록 닫기가 실패하면 파일을 지우지 않는다, 저장소 지우기만 실패하면 성공(다음 정리 몫), 휴지통이 아니면 아무것도 안 한다", async () => {
    S.rows = [asset(1, { id: ID, deleted_at: "2026-12-01T00:00:00Z" })];
    S.rpcError = { code: "P0001", message: "INVALID_TRANSITION: 휴지통에 있는 자료만 영구 삭제할 수 있습니다" };
    expect(await purgeAsset(ID)).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
    expect(S.calls.some((c) => c.startsWith("remove:"))).toBe(false);
    S.rpcError = null;
    S.removeError = { message: "x" };
    S.calls = [];
    expect(await purgeAsset(ID)).toEqual({ ok: true, data: null });
    expect(S.calls.some((c) => c.startsWith("rpc:purge_source_asset"))).toBe(true);
    S.removeError = null;
    S.rows = [asset(1, { id: ID })];
    S.calls = [];
    expect(await purgeAsset(ID)).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
    expect(S.calls.some((c) => c.startsWith("remove:") || c.startsWith("rpc:"))).toBe(false);
  });

  it("30일 지난 휴지통만 정리한다", async () => {
    const old = new Date(Date.now() - 31 * 86400_000).toISOString();
    const recent = new Date(Date.now() - 29 * 86400_000).toISOString();
    S.rows = [asset(1, { id: ID, deleted_at: old }), asset(2, { deleted_at: recent }), asset(3)];
    expect(await purgeExpiredTrash()).toBe(1);
    expect(S.calls.filter((c) => c.startsWith("remove:"))).toEqual(["remove:w1/1/original.pdf"]);
    expect(S.calls).toContain("source_assets.order:deleted_at:asc");
  });

  it("정리는 기록만 닫히고 저장소에 남은 파일을 다시 지운다", async () => {
    S.left = ["w1/9/original.pdf", "w1/8/original.png"];
    expect(await purgeExpiredTrash()).toBe(0);
    expect(S.calls.filter((c) => c.startsWith("remove:"))).toEqual(["remove:w1/9/original.pdf,w1/8/original.png"]);
  });

  it("자료실을 열면 30일 정리는 after 없이 waitUntil 에 맡겨 끝까지 돈다(TS-01)", async () => {
    const old = new Date(Date.now() - 31 * 86400_000).toISOString();
    S.rows = [asset(1, { id: ID, deleted_at: old })];
    await listLibrary();
    expect(S.afterCalls).toBe(0);
    expect(S.waited).toHaveLength(1);
    await S.waited[0];
    expect(S.calls.filter((c) => c.startsWith("remove:"))).toEqual(["remove:w1/1/original.pdf"]);
  });
});
