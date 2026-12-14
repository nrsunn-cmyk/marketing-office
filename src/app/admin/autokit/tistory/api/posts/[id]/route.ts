import { randomUUID } from 'node:crypto'
import { publicationOf } from '@/features/autokit/tistory/utils/autoPublication'
import { retentionCutoffFor } from '@/features/autokit/tistory/utils/retentionExempt'
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/features/autokit/shared/supabase'
import { checkProgramAccessApi } from '@/features/autokit/shared/access'
import { mdLiteToHtml } from '@/features/autokit/tistory/utils/markdown'
import { safeHtml } from '@/features/autokit/blog/utils/safeHtml'
import { removeDuplicateTitleHtml, removeDuplicateTitleLines } from '@/features/autokit/tistory/utils/duplicateTitle'
import { getErrorMessage } from '@/features/autokit/tistory/utils/errorMessage'


/**
 * V8 정규식 백트래킹 오버플로우를 100% 방지하는 Non-Regex Pure String 이미지 추출 함수
 */
function extractBase64ImagesPureString(htmlContent: string): string[] {
  if (!htmlContent) return []
  const images: string[] = []
  let searchIndex = 0

  while (true) {
    const startIdx = htmlContent.indexOf('data:image/', searchIndex)
    if (startIdx === -1) break

    let endIdx = htmlContent.indexOf('"', startIdx)
    const endAltIdx = htmlContent.indexOf(')', startIdx)

    if (endIdx === -1 || (endAltIdx !== -1 && endAltIdx < endIdx)) {
      endIdx = endAltIdx
    }

    if (endIdx === -1) {
      endIdx = Math.min(htmlContent.length, startIdx + 10000)
    }

    const b64Src = htmlContent.slice(startIdx, endIdx)
    images.push(b64Src)
    searchIndex = endIdx
  }

  return images
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 티스토리 글은 본인만 볼 수 있다(공개 블로그가 아님). 서비스 롤로 조회하므로 로그인·이용 권한·소유자를 직접 확인한다.
    const access = await checkProgramAccessApi()
    if (!access.allowed) {
      return NextResponse.json({ error: access.error }, { status: access.status })
    }

    const { id } = await params
    const postId = Number(id)

    if (isNaN(postId)) {
      return NextResponse.json({ error: '유효하지 않은 게시글 ID입니다.' }, { status: 400 })
    }

    const supabase = await createAdminClient()

    const { data: post, error } = await supabase
      .from('autokit_tistory_posts')
      .select(`
        id,
        title,
        excerpt,
        content,
        reading_minutes,
        published_at,
        created_at,
        tistory_publish,
        tistory_run_id,
        source,
        tistory_authors:autokit_tistory_authors (
          id,
          name,
          role,
          avatar_url
        ),
        tistory_post_categories:autokit_tistory_post_categories (
          tistory_categories:autokit_tistory_categories (
            id,
            name,
            slug
          )
        )
      `)
      .eq('id', postId)
      .eq('user_id', access.user.id)
      .gte('created_at', await retentionCutoffFor(access.user.id))
      .single()

    if (error || !post) {
      return NextResponse.json({ error: '게시글을 찾을 수 없습니다.' }, { status: 404 })
    }

    // 편집 화면이 고른 카테고리를 알아야 저장할 때 지워지지 않는다(원본 결함 수정, 블로그와 같음)
    const [{ data: links }, { data: categories, error: catErr }] = await Promise.all([
      supabase.from('autokit_tistory_post_categories').select('category_id').eq('post_id', postId),
      supabase.from('autokit_tistory_categories').select('id, name, slug').eq('user_id', access.user.id).order('sort_order').order('id'),
    ])
    if (!links || catErr) return NextResponse.json({ error: '카테고리를 불러오지 못했습니다.' }, { status: 500 })

    return NextResponse.json({ success: true, data: { ...post, content: safeHtml(post.content ?? ''), category_ids: links.map((l) => l.category_id), all_categories: categories } }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
  } catch (err) {
    return NextResponse.json({ error: '서버 내부 오류가 발생했습니다.', message: getErrorMessage(err) }, { status: 500 })
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await checkProgramAccessApi()
    if (!access.allowed) {
      return NextResponse.json({ error: access.error }, { status: access.status })
    }

    const { id } = await params
    const postId = Number(id)

    if (isNaN(postId)) {
      return NextResponse.json({ error: '유효하지 않은 게시글 ID입니다.' }, { status: 400 })
    }

    const body = await request.json()
    const { title, excerpt, content, contentFormat, category_ids: categoryIds } = body

    if (!title || !title.trim()) {
      return NextResponse.json({ error: '제목을 입력해 주세요.' }, { status: 400 })
    }

    const supabase = await createAdminClient()

    // 1. 기존 DB의 포스트 데이터 조용히 가져오기
    const { data: existingPost, error: fetchErr } = await supabase
      .from('autokit_tistory_posts')
      .select('content,user_id,tistory_publish,created_at')
      .eq('user_id', access.user.id)
      .eq('id', postId)
      .single()

    if (fetchErr || !existingPost) {
      console.error('[Post Edit API Fetch Error]:', fetchErr)
      return NextResponse.json({ error: '기존 게시글 정보를 불러올 수 없습니다.', details: fetchErr }, { status: 404 })
    }

    if (existingPost.user_id !== access.user.id) {
      return NextResponse.json({ error: '본인이 작성한 게시글만 수정할 수 있습니다.' }, { status: 403 })
    }

    if (publicationOf(existingPost.tistory_publish)) return NextResponse.json({ error: '자동 포스팅 실행 원고는 수정할 수 없습니다. 결과 확인 후 새 원고로 복제해 주세요.' }, { status: 409 })

    // 2. V8 정규식 백트래킹이 전면 방지되는 비-정규식 Pure String 파서로 원본 이미지 바이너리 추출
    const existingImages = extractBase64ImagesPureString(existingPost.content || '')

    // 3. 수신한 텍스트의 [첨부이미지 N] 키에 기존 이미지 바이너리 1:1 결합
    let finalMarkdown = content || ''
    existingImages.forEach((imgSrc, idx) => {
      const key = `[첨부이미지 ${idx + 1}]`
      finalMarkdown = finalMarkdown.split(key).join(imgSrc)
    })

    // 4. 최종 마크다운 ➔ HTML 변환
    // RichTextEditor(Tiptap) 비주얼 모드는 이미 완성된 진짜 HTML을 보내므로, 여기서 또
    // mdLiteToHtml(마크다운 전용 변환기)에 통과시키면 <, > 문자가 escape되어 태그가 그대로
    // 화면에 텍스트로 노출된다(2026-09-16 발견). 클라이언트가 contentFormat: 'html'을 명시할
    // 때만 변환 없이 그대로 저장한다.
    const finalHtml = contentFormat === 'html'
      ? removeDuplicateTitleHtml(finalMarkdown, title.trim())
      : mdLiteToHtml(removeDuplicateTitleLines(finalMarkdown, title.trim()))

    // 5. DB 업데이트
    const { data: updatedPost, error: updateErr } = await supabase
      .from('autokit_tistory_posts')
      .update({
        title: title.trim(),
        excerpt: excerpt ? excerpt.trim() : '',
        content: finalHtml,
        tistory_publish: { ...(existingPost.tistory_publish || {}), _revision: randomUUID() },
      })
      .eq('id', postId)
      .eq('user_id', access.user.id)
      .is('tistory_publish->automation->>mode', null)
      .gte('created_at', await retentionCutoffFor(access.user.id))
      .select('id, title, excerpt')
      .single()

    if (updateErr || !updatedPost) {
      console.error('[Post Edit API Update Error]:', updateErr)
      return NextResponse.json({ error: '게시글 DB 수정 저장 중 오류가 발생했습니다.', details: updateErr }, { status: 500 })
    }

    // ★ 카테고리 매핑 업데이트(편집 화면이 보내는 category_ids 를 읽는다 — 원본은 categoryId 를 읽어 카테고리가 저장되지 않았다)
    if (Array.isArray(categoryIds)) {
      const rows = categoryIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).map((category_id) => ({ post_id: postId, category_id, user_id: access.user.id }))
      const { error: delErr } = await supabase.from('autokit_tistory_post_categories').delete().eq('post_id', postId).eq('user_id', access.user.id)
      const { error: catErr } = delErr || !rows.length ? { error: delErr } : await supabase.from('autokit_tistory_post_categories').insert(rows)
      if (catErr) return NextResponse.json({ error: '글은 저장했지만 카테고리를 저장하지 못했습니다.' }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      message: '게시글이 성공적으로 수정되었습니다.',
      data: updatedPost,
    })
  } catch (err) {
    console.error('[Post Edit PUT Exception]:', err)
    return NextResponse.json({
      error: '서버 내부 오류가 발생했습니다.',
      message: getErrorMessage(err),
      details: String(err),
    }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await checkProgramAccessApi()
    if (!access.allowed) {
      return NextResponse.json({ error: access.error }, { status: access.status })
    }

    const { id } = await params
    const postId = Number(id)

    if (isNaN(postId)) {
      return NextResponse.json({ error: '유효하지 않은 게시글 ID입니다.' }, { status: 400 })
    }

    const supabase = await createAdminClient()

    // 0. 본인 게시글인지 확인(티스토리 글은 전부 user_id가 있다)
    const { data: targetPost } = await supabase
      .from('autokit_tistory_posts')
      .select('user_id,tistory_publish')
      .eq('user_id', access.user.id)
      .eq('id', postId)
      .maybeSingle()

    if (!targetPost || targetPost.user_id !== access.user.id) {
      return NextResponse.json({ error: '본인이 작성한 게시글만 삭제할 수 있습니다.' }, { status: 403 })
    }

    if (publicationOf(targetPost.tistory_publish)) return NextResponse.json({ error: '자동 포스팅 실행/발행 기록은 삭제하지 않습니다. 결과를 먼저 확인해 주세요.' }, { status: 409 })

    // 본체의 조건부 삭제가 성공한 뒤 연관 항목을 정리한다. 선점과 경합하면 원고/연관 항목 모두 보존한다.
    const { data: deleted, error } = await supabase.from('autokit_tistory_posts').delete().eq('id', postId).eq('user_id', access.user.id).is('tistory_publish->automation->>mode', null).select('id').maybeSingle()
    if (!error && !deleted) return NextResponse.json({ error: '원고 상태가 바뀌었습니다. 다시 확인해 주세요.' }, { status: 409 })

    if (error) {
      console.error('[Post Delete API Error]:', error)
      return NextResponse.json({ error: '게시글 삭제 중 오류가 발생했습니다.', details: error }, { status: 500 })
    }

    await supabase.from('autokit_tistory_post_categories').delete().eq('post_id', postId).eq('user_id', access.user.id)
    return NextResponse.json({
      success: true,
      message: '게시글이 성공적으로 삭제되었습니다.',
    })
  } catch (err) {
    return NextResponse.json({ error: '서버 내부 오류가 발생했습니다.', message: getErrorMessage(err) }, { status: 500 })
  }
}
