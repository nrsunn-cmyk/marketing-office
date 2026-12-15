import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/features/autokit/shared/supabase'
import { collect24HourNews } from '@/features/autokit/tistory/utils/news/collector'
import { generateSeoPost, AutoPostOptions } from '@/features/autokit/tistory/utils/news/generator'
import { checkProgramAccessApi } from '@/features/autokit/shared/access'
import { getUserApiKey } from '@/features/autokit/shared/api-keys'
import {
  CONTENT_PROVIDER_LABELS,
  DEFAULT_CONTENT_PROVIDER,
  isContentProvider,
  resolveContentModel,
  resolveImageCount,
  resolveImageModel,
  type ContentProvider,
} from '@/features/autokit/tistory/utils/ai/contentModels'
import { getErrorMessage } from '@/features/autokit/tistory/utils/errorMessage'
import { buildPostSource, isCandidateId, type CandidateRow, type SourceMaterial } from '@/features/autokit/tistory/utils/postSource'
import { readNarrativeStructure } from '@/features/autokit/tistory/utils/news/narrativeStructure'
import { classifySourceUrl, pasteSource, readPaste, READ_PDF_MAX, READ_VIDEO_MAX, type ReadSource } from '@/features/autokit/tistory/utils/news/sourceUrl'
import { readPdf, readYoutube } from '@/features/autokit/tistory/utils/news/sourceReaders'

// 글 + 이미지 최대 5장을 한 번에 만들어서 오래 걸릴 수 있다(2026-10-01) — Vercel 최대 시간
export const maxDuration = 300

function normalizeCtaUrl(value: unknown): string {
  const v = typeof value === 'string' ? value.trim() : ''
  if (!v || v === '#') return '#'
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return v
  return 'https://' + v.replace(/^\/+/, '')
}

export async function POST(request: NextRequest) {
  try {
    const access = await checkProgramAccessApi()
    if (!access.allowed) {
      return NextResponse.json({ error: access.error }, { status: access.status })
    }
    const user = access.user

    const body = await request.json()

    // 설정(API키등록·플랫폼연동)에 등록한 본인 키만 사용한다(앱 공용 키 폴백 없음, 2026-08-12 정책).
    const adminClient = await createAdminClient()
    const resolvedApiKey = (await getUserApiKey(user.id, 'gemini')) || undefined

    // 본문 생성 플랫폼·모델(OpenAI/Claude/Gemini 중 회원 선택, 2026-10-01 — SEO 스튜디오와 같은 선택지).
    const contentProvider: ContentProvider = isContentProvider(body.contentProvider) ? body.contentProvider : DEFAULT_CONTENT_PROVIDER
    const contentModel = resolveContentModel(contentProvider, body.contentModel)
    const contentApiKey =
      contentProvider === 'gemini' ? resolvedApiKey : (await getUserApiKey(user.id, contentProvider)) || undefined

    // 본인 키가 없으면 여기서 멈춘다. 예전엔 generator/imageGenerator가 운영자 환경변수 키(GEMINI_API_KEY)로
    if (!contentApiKey) {
      return NextResponse.json(
        {
          code: 'API_KEY_REQUIRED',
          error: `본문 생성에 쓸 ${CONTENT_PROVIDER_LABELS[contentProvider]} API 키가 없습니다. 설정 페이지(API키등록·플랫폼연동)에서 관리자 공용 키를 등록해주세요.`,
        },
        { status: 400 },
      )
    }
    // 2026-10-23: 이미지 0장이면 이미지용 Gemini 키가 없어도 된다(본문을 Gemini로 쓰는 경우는 위에서 이미 확인)
    if (!resolvedApiKey && resolveImageCount(body.imageCount) > 0) {
      return NextResponse.json(
        {
          code: 'API_KEY_REQUIRED',
          error: '이미지 생성(나노바나나)에 쓸 Google Gemini API 키가 없습니다. 설정 페이지(API키등록·플랫폼연동)에서 관리자 공용 키를 등록해주세요.',
        },
        { status: 400 },
      )
    }

    // v1.87 글감 출처: 본인 글감이고 모은 지 30일 안일 때만 저장(아니면 출처 없이 글은 그대로 만든다)
    let postSource = null
    let sourceMaterial: SourceMaterial | undefined
    if (isCandidateId(body.candidateId)) {
      const { data: candidateRow } = await adminClient
        .from('autokit_tistory_candidates')
        .select('id, user_id, source_type, source_input, created_at, title, summary')
        .eq('id', body.candidateId)
        .eq('user_id', user.id)
        .maybeSingle()
      postSource = buildPostSource(candidateRow as CandidateRow | null, user.id)
      if (postSource && candidateRow) sourceMaterial = { title: String(candidateRow.title ?? ''), summary: String(candidateRow.summary ?? ''), label: postSource.label }
    }

    // 2026-11-22 BLK-F4: 원문 붙여넣기(선택, 100~20,000자) — 길이가 틀리면 AI 호출 전에 멈춘다.
    const pasted = readPaste(body.sourcePaste ?? body.source_paste, body.sourcePasteLink ?? body.source_paste_link)
    if (pasted && 'error' in pasted) return NextResponse.json({ error: pasted.error }, { status: 400 })
    const referenceUrls: string[] | undefined = Array.isArray(body.referenceUrls) ? body.referenceUrls : Array.isArray(body.reference_urls) ? body.reference_urls : body.referenceUrl ? [body.referenceUrl] : undefined
    // 참고 주소 중 유튜브 영상만 회원 본인 Gemini 키로 읽는다(최대 3개). 일반 웹 주소는 지금처럼 주소만 지시문에 넘긴다.
    const videoIds = [...new Set((referenceUrls ?? []).filter((u): u is string => typeof u === 'string').map((u) => classifySourceUrl(u)).flatMap((k) => (k.kind === 'youtube' ? [k.videoId] : [])))].slice(0, READ_VIDEO_MAX)
    // BLK-F4 2안: 주소가 .pdf로 끝나면 텍스트 PDF로 읽는다(최대 3개, 키 불필요, 3MB·12초 제한은 readPdf 안에서).
    const pdfUrls = [...new Set((referenceUrls ?? []).filter((u): u is string => typeof u === 'string' && classifySourceUrl(u).kind === 'pdf').map((u) => u.trim()))].slice(0, READ_PDF_MAX)

    // 단일 topic 또는 세부 options 객체 수신 지원
    const options: AutoPostOptions = {
      topic: body.topic || body.keyword || body.query || '',
      sourceMaterial,
      categorySlug: body.category_slug || body.categorySlug,
      tone: body.tone,
      targetAudience: body.targetAudience || body.target_audience,
      wordCount: body.wordCount ? Number(body.wordCount) : body.target_word_count ? Number(body.target_word_count) : undefined,
      keywords: Array.isArray(body.keywords) ? body.keywords : body.keywords ? [body.keywords] : undefined,
      referenceUrls,
      customInstructions: body.customInstructions || body.custom_prompt,
      narrativeStructure: readNarrativeStructure(body.narrativeStructure ?? body.narrative_structure),
      contentProvider,
      contentModel,
      contentApiKey,
      nanoBananaApiKey: resolvedApiKey,
      imageModel: resolveImageModel(body.imageModel || body.nanoBananaModel),
      imageCount: resolveImageCount(body.imageCount),
      storageUserId: user.id,
      cta: body.cta && (body.cta.text || body.cta.url) ? { text: body.cta.text || '자세히 보기', url: normalizeCtaUrl(body.cta.url) } : undefined,
    }

    if (!options.topic || typeof options.topic !== 'string' || !options.topic.trim()) {
      return NextResponse.json(
        { error: '블로그 주제를 입력해 주세요.' },
        { status: 400 }
      )
    }

    console.log(`[AutoPost API] Generating post for topic: "${options.topic.trim()}" (Tone: ${options.tone || '기본'})`)

    // 1. 최근 24시간 뉴스 수집 및 4대 신호 분석 + (BLK-F4) 유튜브 참고 영상 읽기를 동시에 — 실패한 영상은 경고만 남기고 글은 계속 만든다.
    const sourceWarnings: string[] = []
    if (videoIds.length && !resolvedApiKey) sourceWarnings.push('유튜브 참고 영상은 관리자 공용 Gemini API 키가 있어야 읽을 수 있어 주소만 참고했습니다. 자막·내용을 「원문 붙여넣기」에 넣어 주세요.')
    const [newsData, videoResults, pdfResults] = await Promise.all([
      collect24HourNews(options.topic.trim()),
      resolvedApiKey ? Promise.allSettled(videoIds.map((id) => readYoutube(resolvedApiKey, id))) : Promise.resolve([] as PromiseSettledResult<{ title: string; link: string; text: string }>[]),
      Promise.allSettled(pdfUrls.map((url) => readPdf(url))),
    ])
    const readSources: ReadSource[] = []
    videoResults.forEach((r, i) => {
      if (r.status === 'fulfilled') readSources.push({ kind: 'video', ...r.value })
      else sourceWarnings.push(`https://www.youtube.com/watch?v=${videoIds[i]}: ${getErrorMessage(r.reason) || '영상을 읽지 못했습니다.'}`)
    })
    pdfResults.forEach((r, i) => {
      if (r.status === 'fulfilled') readSources.push({ kind: 'pdf', ...r.value })
      else sourceWarnings.push(`${pdfUrls[i]}: ${getErrorMessage(r.reason) || 'PDF를 읽지 못했습니다.'}`)
    })
    if (pasted) readSources.push(pasteSource(pasted))
    options.readSources = readSources

    // 2. 벤치마킹 옵션 반영 SEO 최적화 포스트 생성
    const postData = await generateSeoPost(newsData, options)

    // 3. Supabase DB 연동 및 저장 (Admin Client)
    const supabase = await createAdminClient()

    // (threads처럼 사용자별로 완전히 분리: 공용 시드 저자에 몰아 붙이지 않는다).
    let authorId: number
    const { data: ownAuthor } = await supabase
      .from('autokit_tistory_authors')
      .select('id')
      .eq('user_id', user.id)
      .maybeSingle()

    if (ownAuthor) {
      authorId = ownAuthor.id
    } else {
      const { data: createdAuthor, error: authorError } = await supabase
        .from('autokit_tistory_authors')
        .insert({ name: '관리자', role: '작성자', user_id: user.id })
        .select('id')
        .single()

      if (authorError || !createdAuthor) {
        console.error('[AutoPost API] 저자 프로필 생성 오류:', authorError)
        return NextResponse.json(
          { error: '작성자 프로필 생성 중 오류가 발생했습니다.', details: authorError },
          { status: 500 }
        )
      }
      authorId = createdAuthor.id
    }

    // 3.2 카테고리 ID 가져오기 (다중 카테고리 지원)
    const requestCategorySlugs: string[] = Array.isArray(body.category_slugs)
      ? body.category_slugs
      : Array.isArray(body.categorySlugs)
      ? body.categorySlugs
      : body.category_slug || body.categorySlug
      ? [body.category_slug || body.categorySlug]
      : []

    let targetCategoryIds: number[] = []

    if (requestCategorySlugs.length > 0) {
      const { data: matchedCats } = await supabase
        .from('autokit_tistory_categories')
        .select('id')
        .eq('user_id', user.id) // 서비스 롤은 RLS를 우회하므로 본인 카테고리만 직접 걸러야 한다
        .in('slug', requestCategorySlugs)

      if (matchedCats && matchedCats.length > 0) {
        targetCategoryIds = matchedCats.map((c) => c.id)
      }
    }

    if (targetCategoryIds.length === 0) {
      const { data: catData } = await supabase
        .from('autokit_tistory_categories')
        .select('id')
        .eq('user_id', user.id)
        .eq('slug', postData.categorySlug)
        .maybeSingle()

      if (catData?.id) {
        targetCategoryIds.push(catData.id)
      } else {
        const { data: firstCategory } = await supabase
          .from('autokit_tistory_categories')
          .select('id')
          .eq('user_id', user.id)
          .order('sort_order', { ascending: true })
          .limit(1)
          .maybeSingle()
        if (firstCategory?.id) targetCategoryIds.push(firstCategory.id)
      }
    }

    // 3.3 tistory_posts 테이블에 등록 (PostgreSQL DEFAULT IDENTITY 시퀀스 사용)
    const { data: createdPost, error: postError } = await supabase
      .from('autokit_tistory_posts')
      .insert({
        title: postData.title,
        excerpt: postData.excerpt,
        content: postData.contentHtml,
        author_id: authorId,
        user_id: user.id,
        reading_minutes: postData.readingMinutes,
        source: postSource,
      })
      .select('id, title, published_at')
      .single()

    if (postError || !createdPost) {
      console.error('[AutoPost API] DB insert error:', postError)
      return NextResponse.json(
        {
          error: `게시글 DB 저장 오류: ${postError?.message || '알 수 없는 오류'}. Supabase 대시보드에서 RLS 해제(ALTER TABLE tistory_posts DISABLE ROW LEVEL SECURITY;)가 필요할 수 있습니다.`,
          details: postError,
        },
        { status: 500 }
      )
    }

    // 3.4 tistory_post_categories 다중 매핑 등록
    if (targetCategoryIds.length > 0) {
      const pcRows = targetCategoryIds.map((cid) => ({
        post_id: createdPost.id,
        category_id: cid,
        user_id: user.id,
      }))
      await supabase.from('autokit_tistory_post_categories').insert(pcRows)
    }

    const postUrl = `/admin/autokit/tistory/posts/${createdPost.id}`

    console.log(`[AutoPost API] Successfully published post ID #${createdPost.id}: "${createdPost.title}"`)

    return NextResponse.json({
      success: true,
      message: '맞춤형 옵션 기반 AI 블로그 글이 성공적으로 등록되었습니다.',
      sourceWarnings,
      data: {
        postId: createdPost.id,
        postUrl,
        title: createdPost.title,
        excerpt: postData.excerpt,
        topic: options.topic,
        collectedNewsCount: newsData.articles.length,
        signals: newsData.signals,
        publishedAt: createdPost.published_at,
      },
    })
  } catch (error) {
    console.error('[AutoPost API] Internal Server Error:', error)
    return NextResponse.json(
      // 고른 모델의 생성 실패 사유(키 한도 초과, 모델 미지원 등)를 화면에 그대로 보여준다.
      { error: getErrorMessage(error) || '서버 내부 오류가 발생했습니다.', message: getErrorMessage(error) },
      { status: 500 }
    )
  }
}
