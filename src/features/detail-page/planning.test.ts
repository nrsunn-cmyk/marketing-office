import { describe, expect, it } from "vitest";
import { countReviews, prepareCopy, sections, skills } from "./planning";
import { copyWorkbook } from "./workbook";

describe("상세페이지 제작 준비", () => {
  it("11개 스킬과 15개 섹션 중 엑셀 대상 10개를 구분한다", () => {
    expect(skills).toHaveLength(11);
    expect(sections).toHaveLength(15);
    const data = prepareCopy(sections.map((_, i) => i), "", [], []);
    expect(data.map(s => s.headers.length)).toEqual([5, 5, 6, 7, 7, 4, 9, 8, 3, 6]);
  });

  it("빈 줄과 중복을 제외하고 첫 원문 순서를 보존한다", () => {
    expect(countReviews(" 가 \r\n\n나\n가")).toEqual({
      reviews: ["가", "나"], total: 4, empty: 1, duplicates: 1,
    });
    expect(countReviews("").total).toBe(0);
  });

  it("선택 순서대로 내보내고 가격과 없는 후기는 비워 둔다", () => {
    const data = prepareCopy([9, 2, 5, 12, 7], "상품", ["강점"], ["원문"]);
    expect(data.map(s => s.name)).toEqual(["10_FAQ", "03_특장점", "06_고객리뷰", "08_상품구성"]);
    expect(data[1].rows[0].slice(0, 3)).toEqual(["제품 특장점", "", "강점"]);
    expect(data[2].rows.map(row => row[2])).toEqual(["원문", "", "", ""]);
    expect(data[3].rows.flat().every(v => v === "")).toBe(true);
  });

  it("01에는 구분자 앞 키워드만 넣고 구분자가 없는 강점은 유지한다", () => {
    const [intro] = prepareCopy([0], "상품", [
      "휴대성 | 작은 가방에도 들어갑니다", "세척이 간편한 분리형 구조", "저소음|조용합니다",
    ], []);
    expect(intro.rows[0]).toEqual(["상품", "", "휴대성", "세척이 간편한 분리형 구조", "저소음"]);
  });

  it("03은 키워드와 설명을 분리하고 긴 원문은 자르지 않는다", () => {
    const [sheet] = prepareCopy([2], "긴 제품 설명", [
      "휴대성 | 작은 가방에도 들어갑니다", "세척이 간편한 분리형 구조", "저소음",
    ], []);
    expect(sheet.rows).toEqual([
      ["제품 특장점", "", "휴대성", "", "저소음", ""],
      ["", "", "작은 가방에도 들어갑니다", "세척이 간편한 분리형 구조", "", ""],
    ]);
  });

  it("수식 같은 입력과 XML 특수문자를 텍스트로 저장한다", () => {
    const bytes = copyWorkbook(prepareCopy([0], "=1+1", ["A & B <C>"], []));
    const xml = new TextDecoder().decode(bytes);
    expect(xml).toContain(">=1+1</t>");
    expect(xml).toContain("A &amp; B &lt;C&gt;");
    expect(xml).not.toContain("<f>");
  });

  it("엑셀 셀 한도를 초과한 리뷰를 조용히 자르지 않는다", () => {
    expect(() => copyWorkbook(prepareCopy([5], "", [], ["가".repeat(32768)]))).toThrow(/글자 수/);
  });
});
