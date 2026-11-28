/** 프로젝트 정보 고치기 (UX-SCENARIO-AUDIT-06 D1, AGY 확정 msg_42519a9bd7b3). 성공·충돌 안내는 서버 문구를 그대로 쓴다 */
export const PROJECT_EDIT_COPY = {
  summary: "프로젝트 정보 고치기",
  submit: "프로젝트 정보 저장",
} as const;

/** 예산 입력 칸의 처음 값: 저장된 원 단위 숫자를 쉼표 넣어 보여 준다(서버는 쉼표를 받아들인다). 없으면 빈 칸 */
export function budgetInputValue(budgetWon: number | null): string {
  return budgetWon == null ? "" : budgetWon.toLocaleString("ko-KR");
}
