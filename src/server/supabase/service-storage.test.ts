import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const created: Array<[string, string]> = [];
vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, key: string) => {
    created.push([url, key]);
    return {
      storage: { from: () => ({ createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://s.test/${path}` }, error: null }) }) },
    };
  },
}));
const { serviceSignedUrlMaker } = await import("./service-storage");

/** C05 예외 후보: 주인님이 켜기 전(CLIENT_PROGRESS_FILE_LINKS=on 아님)에는 관리자 키 연결을 만들지 않는다 */
const ENV = ["CLIENT_PROGRESS_FILE_LINKS", "SUPABASE_SECRET_KEY", "NEXT_PUBLIC_SUPABASE_URL"] as const;
afterEach(() => {
  for (const k of ENV) delete process.env[k];
  created.length = 0;
});

describe("고객 파일 받기 서버 전용 연결", () => {
  it("켜짐 표시가 없거나 키·주소가 없으면 null(연결을 만들지 않음)", async () => {
    process.env.SUPABASE_SECRET_KEY = "sk";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://x.test";
    expect(await serviceSignedUrlMaker()).toBeNull();
    process.env.CLIENT_PROGRESS_FILE_LINKS = "true";
    expect(await serviceSignedUrlMaker()).toBeNull();
    process.env.CLIENT_PROGRESS_FILE_LINKS = "on";
    delete process.env.SUPABASE_SECRET_KEY;
    expect(await serviceSignedUrlMaker()).toBeNull();
    expect(created).toEqual([]);
  });
  it("켜짐 + 키 + 주소면 서명 링크를 만든다", async () => {
    Object.assign(process.env, { CLIENT_PROGRESS_FILE_LINKS: "on", SUPABASE_SECRET_KEY: "sk", NEXT_PUBLIC_SUPABASE_URL: "https://x.test" });
    const sign = await serviceSignedUrlMaker();
    expect(await sign!("client-progress", "p/i/u.pdf", 300)).toBe("https://s.test/p/i/u.pdf");
    expect(created).toEqual([["https://x.test", "sk"]]);
  });
});
