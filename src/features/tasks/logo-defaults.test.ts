import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { buildLogoBrief } from "@/domain/logo/brief";

/** LOGO-NAME-LEAK-01: 상담에서 옮긴 고객 메모(담당자·연락처)가 로고 문구·이미지 프롬프트로 나가지 않는다 */
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ getAll: () => [] }) }));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
const { logoDefaults } = await import("./server");

const memo = [
  "공개 상담 ND-261211-ABC123에서 옮김(2026-12-11 10:00 접수)",
  "담당자: 김합성",
  "연락처: 010-0000-0000",
  "서비스: 로고",
  "예산: 100만원",
  "요청 내용:",
  "김합성에게 010-0000-0000 으로 연락 주세요",
].join("\n");
const detail = (description: string | null, products: string | null = null) =>
  ({
    versions: [],
    workspaceName: "업무실",
    client: { id: "c", name: "합성 회사", industry: "카페", description },
    profile: products === null ? null : { products, audience: null, strengths: [] },
  }) as unknown as Parameters<typeof logoDefaults>[0];

describe("로고 입력 기본값", () => {
  it.each([["그대로", memo], ["앞에 메모를 더 적음", `중요 고객\n${memo}`], ["줄바꿈이 CRLF", memo.replaceAll("\n", "\r\n")]])("상담 메모는 넣지 않는다(%s)", (_, text) => {
    const input = logoDefaults(detail(text));
    expect(input.description).toBeNull();
    expect(JSON.stringify(buildLogoBrief(input))).not.toMatch(/김합성|010-0000|100만원/);
    expect(logoDefaults(detail(text, "커피 원두")).description).toBe("커피 원두");
  });
  it.each([
    ["머리글 줄 삭제", memo.split("\n").slice(1).join("\n")],
    ["머리글 낱말 변경", memo.replace("공개 상담", "상담 접수")],
    ["접수번호 삭제", memo.replace("ND-261211-ABC123", "")],
    ["머리글 띄어쓰기", memo.replace("공개 상담", "공개상담")],
    ["항목 띄어쓰기", memo.split("\n").slice(1).join("\n").replace("담당자:", " 담당자 :").replace("연락처:", "연락처:  ")],
  ])("머리글을 고친 상담 메모도 넣지 않는다(%s)", (_, text) => {
    expect(logoDefaults(detail(text)).description).toBeNull();
  });
  it("직접 적은 고객 설명은 그대로 쓴다", () => {
    expect(logoDefaults(detail("동네 카페", "커피 원두")).description).toBe("동네 카페");
    expect(logoDefaults(detail("공개 상담 이벤트를 자주 여는 카페")).description).toBe("공개 상담 이벤트를 자주 여는 카페");
    expect(logoDefaults(detail("담당자: 와 연락처: 를 안내하는 콜센터")).description).toBe("담당자: 와 연락처: 를 안내하는 콜센터");
    expect(logoDefaults(detail(null)).description).toBeNull();
  });
  it("DB 가 만드는 메모 머리글과 같은 모양을 본다(바뀌면 함께 고친다)", () => {
    const sql = readFileSync("supabase/migrations/20261210002000_inquiry_convert_status.sql", "utf8");
    expect(sql).toContain("'공개 상담 ' || q.ref_code || '에서 옮김('");
    expect(sql).toContain("'담당자: ' || q.contact_name");
    expect(sql).toContain("'연락처: ' || q.phone");
  });
});
