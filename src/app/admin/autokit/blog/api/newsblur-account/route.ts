import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/features/autokit/shared/supabase'
import { checkProgramAccessApi } from '@/features/autokit/shared/access'
import { encryptKey } from '@/features/autokit/shared/crypto'
import { newsblurLogin } from '@/features/autokit/blog/utils/ai/collector'


/** NewsBlur 계정을 연결한다 (저장 전에 실제로 로그인이 되는지 먼저 확인한다). */
export async function POST(request: NextRequest) {
  const access = await checkProgramAccessApi()
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }
  const user = access.user

  const body = await request.json()
  const username = String(body.username ?? '').trim()
  const password = String(body.password ?? '').trim()
  if (!username || !password) {
    return NextResponse.json({ error: '아이디와 비밀번호를 모두 입력해주세요.' }, { status: 400 })
  }

  try {
    await newsblurLogin(username, password)
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'NewsBlur 로그인 확인에 실패했습니다.' },
      { status: 400 },
    )
  }

  const supabase = await createAdminClient()
  // AUTOKIT-SHARED-KEYS-01: 모든 관리자 계정이 같이 쓰는 1줄. 다른 관리자가 저장한 줄을 지우고 내 이름으로 쓴다
  await supabase.from('autokit_newsblur_accounts').delete().neq('user_id', user.id)
  const { error } = await supabase
    .from('autokit_newsblur_accounts')
    .upsert({ user_id: user.id, username, password: encryptKey(password, `${user.id}:newsblur_password`) }, { onConflict: 'user_id' })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}

/** NewsBlur 계정 연결을 해제한다. */
export async function DELETE() {
  const access = await checkProgramAccessApi()
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }
  const user = access.user

  const supabase = await createAdminClient()
  await supabase.from('autokit_newsblur_accounts').delete().not('user_id', 'is', null)

  return NextResponse.json({ success: true })
}
