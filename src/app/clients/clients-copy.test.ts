import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLIENTS_COPY } from "./clients-copy";

describe("고객 검색 안내 (UX-SCENARIO-AUDIT-07 C3)", () => {
  it("확정 문구, 검색 칸 이름표로 쓴다", () => {
    expect(CLIENTS_COPY.searchLabel).toBe("고객명 또는 업종으로 검색");
    const page = readFileSync(join(process.cwd(), "src/app/clients/page.tsx"), "utf8");
    expect(page).toContain("{CLIENTS_COPY.searchLabel}");
    // 기존 E2E 는 getByLabel("검색")(일부 일치)로 찾는다 — 이름표에 '검색'이 남아 있어야 한다
    expect(CLIENTS_COPY.searchLabel).toContain("검색");
  });
});
