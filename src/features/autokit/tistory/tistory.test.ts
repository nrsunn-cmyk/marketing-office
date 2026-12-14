import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { publicationOf, publicationFingerprint, tistoryPostUrl } = await import("./utils/autoPublication");
const { readTistoryPublish, DEFAULT_TISTORY_PUBLISH } = await import("./utils/tistoryPublish");
const { retentionCutoffFor } = await import("./utils/retentionExempt");
const { extensionToken } = await import("./extension-api");

describe("티스토리 도구(AUTOKIT-TISTORY-01)", () => {
  it("자동 발행 기록: mode auto 만 읽고, 원고·발행 설정이 바뀌면 지문이 달라진다", () => {
    expect(publicationOf({ automation: { mode: "auto", state: "queued" } })).toEqual({ mode: "auto", state: "queued" });
    expect(publicationOf({ automation: { mode: "manual" } })).toBeNull();
    expect(publicationOf(null)).toBeNull();
    const row = { title: "제목", content: "본문", tistory_publish: { category: "a", timing: "now", automation: { mode: "auto" } } };
    expect(publicationFingerprint(row)).toBe(publicationFingerprint({ ...row, tistory_publish: { ...row.tistory_publish, automation: { mode: "auto", state: "x" } } }));
    expect(publicationFingerprint(row)).not.toBe(publicationFingerprint({ ...row, title: "다른 제목" }));
    expect(publicationFingerprint(row)).not.toBe(publicationFingerprint({ ...row, tistory_publish: { ...row.tistory_publish, category: "b" } }));
  });

  it("게시 주소는 그 블로그의 https 글 주소만 받는다", () => {
    expect(tistoryPostUrl("https://myblog.tistory.com/12/", "myblog")).toBe("https://myblog.tistory.com/12");
    expect(tistoryPostUrl("https://myblog.tistory.com/entry/%EA%B8%80", "myblog")).toBe("https://myblog.tistory.com/entry/%EA%B8%80");
    for (const bad of ["http://myblog.tistory.com/12", "https://other.tistory.com/12", "https://myblog.tistory.com/manage", "https://u:p@myblog.tistory.com/12", "x"])
      expect(tistoryPostUrl(bad, "myblog"), bad).toBeNull();
  });

  it("발행 설정이 없으면 기본값, 관리자는 보관 기간 제한이 없다, 연결 코드 형식만 받는다", async () => {
    expect(readTistoryPublish(null)).toEqual(DEFAULT_TISTORY_PUBLISH);
    expect(await retentionCutoffFor("u")).toBe("1970-01-01T00:00:00.000Z");
    const req = (auth: string) => new Request("https://x", { headers: { authorization: auth } });
    expect(extensionToken(req("Bearer pat_" + "a".repeat(64)))).toBe("pat_" + "a".repeat(64));
    expect(extensionToken(req("Bearer pat_" + "A".repeat(64)))).toBeNull();
    expect(extensionToken(req("Bearer ak_" + "a".repeat(64)))).toBeNull();
  });

  it("크롬 확장은 앱 주소만 부르고, 내려받을 때 채울 자리표시가 있다", () => {
    const root = path.join(__dirname, "extension");
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.(js|json|html)$/.test(f));
    const text = files.map((f) => readFileSync(path.join(root, f), "utf8")).join("\n");
    expect(text).not.toMatch(/["'`]\/api\/extension\//);
    expect(text).not.toMatch(/\/downloads\//);
    expect(text).toContain("/api/autokit/tistory/extension/task");
    expect(text).toContain("/admin/autokit/tistory/api/extension-zip");
    for (const mark of ["__SITE_URL__", "__SUPABASE_URL__", "__VERSION__", "__VERSION_NAME__"]) expect(text, mark).toContain(mark);
  });
});
