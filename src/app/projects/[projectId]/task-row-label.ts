/**
 * 프로젝트 작업 줄 이름: "로고 브리프 (11월 28일)"(UX-SCENARIO-AUDIT-06 D2, AGY 확정 msg_ef5e1d8e8e87).
 * 유형 이름에 가운뎃점이 있어도 점이 두 번 나오지 않게 날짜를 괄호로 묶는다(QA-AUDIT06-FIXES-01 P1, AGY 확정 msg_b4b08f474f71)
 */
export function taskRowLabel(typeLabel: string, shortDate: string): string {
  return `${typeLabel} (${shortDate})`;
}
