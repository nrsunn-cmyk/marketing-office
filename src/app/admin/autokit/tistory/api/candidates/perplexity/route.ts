import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/features/autokit/shared/supabase'
import { checkProgramAccessApi } from '@/features/autokit/shared/access'
import { getUserApiKey } from '@/features/autokit/shared/api-keys'

import { searchPerplexityTrending, structureBlogCandidates, type BlogCandidateDraft } from '@/features/autokit/tistory/utils/ai/collector'
import { isPerplexityRequestError, perplexityHttpStatus } from '@/features/autokit/tistory/utils/ai/perplexityErrors'
import { validatePerplexitySetting } from '@/features/autokit/tistory/utils/ai/perplexityModels'
import { MEMBER_MISMATCH_MESSAGE, expectedMemberBlocked } from '@/features/autokit/tistory/utils/expectedMember'

async function insertCandidates(
  supabase: Awaited<ReturnType<typeof createAdminClient>>,
  userId: string,
  sourceInput: string,
  drafts: BlogCandidateDraft[],
  categoryId: number | null,
) {
  const now = Date.now()
  const { error } = await supabase.from('autokit_tistory_candidates').insert(
    drafts.map((d, i) => ({
      user_id: userId,
      source_type: 'perplexity' as const,
      source_input: sourceInput,
      title: d.title,
      summary: d.summary ?? '',
      keywords: d.keywords ?? [],
      category_id: categoryId,
      created_at: new Date(now - i).toISOString(),
    })),
  )
  if (error) throw new Error(error.message)
}

/** 방식 3: Perplexity — 시드 주제로 현재 트렌딩 앵글을 찾아 블로그 주제 후보를 생성한다. */
export async function POST(request: NextRequest) {
  const access = await checkProgramAccessApi()
  if (!access.allowed) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }
  const user = access.user

  const body = await request.json()
  const topic = String(body.topic ?? '').trim()
  const categoryId = body.categoryId ? Number(body.categoryId) : null
  if (!topic) {
    return NextResponse.json({ error: '주제를 입력해주세요.' }, { status: 400 })
  }
  // 2026-11-26 Master msg_e93e638ed8fa: 화면이 확인한 회원과 서버 인증 회원이 다르면 키 조회·외부 호출 전에 막는다.
  // 저장 설정(비용이 달라지는 새 방식)을 보낸 요청은 기대 회원이 반드시 있어야 하고, 예전 Sonar 요청은 보냈을 때만 비교한다.
  if (expectedMemberBlocked(request, user.id, body.perplexitySetting !== undefined && body.perplexitySetting !== null)) {
    return NextResponse.json({ error: MEMBER_MISMATCH_MESSAGE, code: 'member_mismatch' }, { status: 409 })
  }
  // 2026-11-26 Master msg_af77ea257874: 화면이 보낸 저장 설정을 제공자 요청 전에 다시 검사한다. 보내지 않으면(저장 설정 없음) 지금 Sonar.
  const setting = validatePerplexitySetting(body.perplexitySetting ?? null)
  if (!setting.ok) {
    return NextResponse.json({ error: setting.error, code: 'setting' }, { status: 400 })
  }

  try {
    const supabase = await createAdminClient()
    const perplexityKey = (await getUserApiKey(user.id, 'perplexity')) ?? ''
    const openaiKey = (await getUserApiKey(user.id, 'openai')) ?? ''
    const trendText = await searchPerplexityTrending(
      topic,
      perplexityKey,
      setting.mode === 'search_model' ? { mode: 'search_model', model: setting.model } : { mode: setting.mode },
    )
    const drafts = await structureBlogCandidates({ rawText: trendText, maxItems: 5, apiKey: openaiKey })
    await insertCandidates(supabase, user.id, topic, drafts, categoryId)
    return NextResponse.json({ success: true, count: drafts.length })
  } catch (err) {
    // 2026-11-26 BLOG-PPLX-TIER-A: Perplexity 실패는 분류된 안내·코드로(원문 없음). 자료 수집에서 멈췄으므로 구조화·저장은 일어나지 않았다.
    if (isPerplexityRequestError(err)) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: perplexityHttpStatus(err.code) })
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '알 수 없는 오류가 발생했습니다.' },
      { status: 500 },
    )
  }
}
