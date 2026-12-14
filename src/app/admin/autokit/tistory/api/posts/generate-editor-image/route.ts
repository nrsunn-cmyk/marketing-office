import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/features/autokit/shared/supabase'
import { checkProgramAccessApi } from '@/features/autokit/shared/access'
import { getUserApiKey } from '@/features/autokit/shared/api-keys'
import { generateEditorImage } from '@/features/autokit/tistory/utils/ai/editorImage'
import { uploadDataUriImage } from '@/features/autokit/tistory/utils/imageStorage'
import { getErrorMessage } from '@/features/autokit/tistory/utils/errorMessage'


/**
 * 에디터 툴바("✨ AI 이미지 생성")에서 프롬프트 하나로 이미지 1장을 즉석 생성한다.
 * 생성한 이미지는 Supabase Storage(post-images)에 올리고 공개 주소를 돌려준다
 * (2026-10-01 — 예전엔 base64를 그대로 글 본문에 넣었다. utils/imageStorage.ts 참고).
 */
export async function POST(request: NextRequest) {
  const access = await checkProgramAccessApi()
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }

  const body = await request.json().catch(() => ({}))
  const prompt = String(body?.prompt ?? '').trim()
  if (!prompt) {
    return NextResponse.json({ error: '이미지로 만들 내용을 입력해주세요.' }, { status: 400 })
  }

  const supabase = await createAdminClient()
  const apiKey = await getUserApiKey(access.user.id, 'gemini')
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Gemini API 키가 등록되어 있지 않습니다. 설정 페이지에서 먼저 등록해주세요.' },
      { status: 400 },
    )
  }

  try {
    const dataUri = await generateEditorImage(prompt, apiKey)
    const url = await uploadDataUriImage(access.user.id, dataUri)
    return NextResponse.json({ success: true, url })
  } catch (err) {
    console.error('[Editor Image Generate Error]:', err)
    return NextResponse.json({ error: getErrorMessage(err) || '이미지 생성에 실패했습니다.' }, { status: 500 })
  }
}
