import { NextResponse } from 'next/server'
import { decryptKey } from '@/features/autokit/shared/crypto'
import { createAdminClient } from '@/features/autokit/shared/supabase'
import { checkProgramAccessApi } from '@/features/autokit/shared/access'
import { newsblurLogin, fetchNewsblurFeeds } from '@/features/autokit/tistory/utils/ai/collector'


/** 연결된 NewsBlur 계정의 구독 피드 목록을 가져온다. */
export async function GET() {
  const access = await checkProgramAccessApi()
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }
  const user = access.user

  const supabase = await createAdminClient()
  const { data: account } = await supabase
    .from('autokit_newsblur_accounts')
    .select('username, password')
    .eq('user_id', user.id)
    .maybeSingle()

  if (!account) {
    return NextResponse.json({ connected: false, feeds: [] })
  }

  try {
    const sessionCookie = await newsblurLogin(account.username, decryptKey(account.password, `${user.id}:newsblur_password`))
    const feeds = await fetchNewsblurFeeds(sessionCookie)
    return NextResponse.json({ connected: true, username: account.username, feeds })
  } catch (err) {
    return NextResponse.json({
      connected: true,
      username: account.username,
      feeds: [],
      error: err instanceof Error ? err.message : 'NewsBlur 구독 피드 목록을 불러오지 못했습니다.',
    })
  }
}
