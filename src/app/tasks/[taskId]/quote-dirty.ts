/**
 * 견적 편집기의 '저장하지 않은 변경' 판단 (UX-SCENARIO-AUDIT-07 Q1).
 * 마지막으로 저장에 성공한 입력(처음에는 화면을 열 때의 입력)과 지금 입력을 그대로 비교한다.
 */
export const QUOTE_FINALIZE_COPY = {
  // AGY 확정 msg_72d7805ef68f
  unsaved: "저장하지 않은 변경 사항이 있습니다. 먼저 초안을 저장한 뒤 확정해 주세요.",
} as const;

export function isQuoteDirty(savedPayload: string, currentPayload: string): boolean {
  return savedPayload !== currentPayload;
}
