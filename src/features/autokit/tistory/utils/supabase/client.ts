'use client'

import { whoami } from '@/features/autokit/tistory/data-actions'

// 원본은 화면마다 브라우저 Supabase 연결로 로그인 회원을 확인했다. 이 앱은 브라우저에 DB 연결을 두지 않으므로
// 같은 모양의 auth 만 남겨 서버(관리자 확인)에 묻는다. DB 읽기·쓰기는 data-actions.ts 서버 액션으로 옮겼다.
type User = { id: string; email?: string | null }
type Session = { user: User } | null

export function createClient() {
  return {
    auth: {
      getUser: async (): Promise<{ data: { user: User | null } }> => ({ data: { user: await whoami().catch(() => null) } }),
      // 관리자 화면은 로그아웃하면 페이지를 떠나므로 바뀜 알림이 없다.
      onAuthStateChange: (_callback: (event: string, session: Session) => void) => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  }
}
