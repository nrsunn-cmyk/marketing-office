// 원본: 30일 보관 열외 회원인지 서버에 물었다(/api/retention-status). 이 앱은 관리자만 쓰고 자동 삭제가 없어 늘 열외다.
export function useRetentionExempt(): boolean {
  return true
}
