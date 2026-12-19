/** 입력 확정과 PPTX 조립에서 같은 이름 규칙을 사용한다. */
export function isStoryboardFontName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64
    && value.trim() === value && !/[\p{Cc}<>"'&]|TODO|\{\{/u.test(value)
    && !/^[\s\u200B-\u200D\u2060]+$/u.test(value);
}
