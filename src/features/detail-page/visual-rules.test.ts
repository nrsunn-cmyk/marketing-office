import { expect, it } from "vitest";
import { skills } from "./planning";
import { visualRules } from "./visual-rules";

it("시각 규칙은 이미지와 색을 다루는 네 스킬에만 붙는다", () => {
  expect(skills.filter((_, i) => visualRules(i)).map(([name]) => name))
    .toEqual(["이미지 기획", "컬러", "Midjourney", "Nano Banana"]);
});
