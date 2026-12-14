// 원본: 30일 보관 열외 회원(관리자·시험 계정)은 기간과 관계없이 원고를 보고 쓴다(profiles.retention_exempt).
// 이 앱은 관리자만 쓰고 자동 삭제를 하지 않으므로(블로그와 같음) 늘 열외로 본다.
export async function retentionCutoffFor(_userId: string): Promise<string> {
  return '1970-01-01T00:00:00.000Z'
}
