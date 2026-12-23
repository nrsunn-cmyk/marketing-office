import { skills } from "./planning";

const visualSkills = ["이미지 기획", "컬러", "Midjourney", "Nano Banana"];

const rules = "시각 규칙 · 글자는 기울이지 않고 수평으로 놓으세요. 화면의 20~30%는 비우고 포인트 색은 5~15%만 쓰세요. 그라데이션과 글로우는 쓰지 말고, 섹션마다 일러스트나 사진은 하나로 통일하세요. 브랜드 지침이 있으면 그것을 우선하세요.";

/** 시각 결과물을 다루는 스킬에만 조판 규칙을 덧붙인다. 원본: .claude/skills/editorial-minimal-design */
export function visualRules(skill: number) {
  return visualSkills.includes(skills[skill][0]) && rules;
}
