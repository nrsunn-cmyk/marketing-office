import { beforeEach, describe, expect, it, vi } from "vitest";

/** ADM-A5 CSV 내려받기 route: 관리자 확인·조건 전달·머리글(가짜 서버 함수) */
const st = vi.hoisted(() => ({ admin: true, result: null as unknown, args: [] as unknown[] }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => st.admin }));
vi.mock("@/features/admin/inquiry-search", () => ({
  exportAdminPublicInquiriesCsv: async (a: unknown) => {
    st.args.push(a);
    return st.result;
  },
}));
const { GET } = await import("./route");

const req = (q: string) => new Request(`http://localhost/admin/inquiries/export?${q}`);
beforeEach(() => {
  st.admin = true;
  st.args.length = 0;
  st.result = { ok: true, data: { csv: "﻿\"a\"\r\n", count: 1, filename: "nadaum-inquiries-2026-11-01_2026-11-30.csv" } };
});

describe("CSV 내려받기 route", () => {
  it("관리자가 아니면 404, 서버 함수를 부르지 않는다", async () => {
    st.admin = false;
    const r = await GET(req("from=2026-11-01&to=2026-11-30"));
    expect(r.status).toBe(404);
    expect(st.args).toEqual([]);
  });
  it("조건을 그대로(길이만 자름, 모르는 상태는 버림) 넘기고 첨부 파일·캐시 금지로 돌려준다", async () => {
    const r = await GET(req(`q=${encodeURIComponent("꽃".repeat(70))}&from=2026-11-01&to=2026-11-30&status=done`));
    expect(st.args[0]).toEqual({ q: "꽃".repeat(60), from: "2026-11-01", to: "2026-11-30", status: null });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="nadaum-inquiries-2026-11-01_2026-11-30.csv"');
    expect(r.headers.get("cache-control")).toBe("no-store");
    // text() 는 읽을 때 BOM 을 떼므로 실제 바이트로 본다(엑셀 한글용 BOM EF BB BF 가 맨 앞에 있어야 한다)
    expect([...new Uint8Array(await r.arrayBuffer())].slice(0, 4)).toEqual([0xef, 0xbb, 0xbf, 0x22]);
  });
  it("조건 오류는 400 한글 안내, 비관리자 판정이 DB 에서 나면 404", async () => {
    st.result = { ok: false, code: "VALIDATION", message: "내보낼 접수 기간(시작일·끝일)을 골라 주세요." };
    const r = await GET(req("q=꽃"));
    expect(r.status).toBe(400);
    expect(await r.text()).toContain("내보낼 접수 기간");
    expect(r.headers.get("cache-control")).toBe("no-store");
    st.result = { ok: false, code: "NOT_FOUND", message: "페이지를 찾을 수 없습니다." };
    expect((await GET(req("from=2026-11-01&to=2026-11-30"))).status).toBe(404);
  });
});
