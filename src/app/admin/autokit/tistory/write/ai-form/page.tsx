'use client'


import { openAIModelBadge, openAIModelTierHint, openAIModelNotice } from '@/features/autokit/tistory/utils/ai/openaiRequestParams'
import { buildPostSource, isCandidateId, SOURCE_KIND_LABELS, type CandidateRow, type PostSource } from '@/features/autokit/tistory/utils/postSource'
import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/features/autokit/tistory/utils/supabase/client'
import { getCandidateSource, listCategories } from '@/features/autokit/tistory/data-actions'
import { getBlogBasePath, getBlogAuthPath } from '@/features/autokit/tistory/utils/basePath'
import {
  CONTENT_PROVIDER_LABELS,
  CONTENT_PROVIDERS,
  DEFAULT_CONTENT_PROVIDER,
  DEFAULT_IMAGE_COUNT,
  DEFAULT_IMAGE_MODEL,
  IMAGE_COUNT_OPTIONS,
  IMAGE_MODEL_OPTIONS,
  IMAGE_PROVIDER_LABEL,
  contentModelLabel,
  findContentModel,
  findImageModel,
  getContentModels,
  imageModelLabel,
  getDefaultContentModel,
  isContentProvider,
  resolveContentModel,
  resolveImageCount,
  resolveImageModel,
  type ContentProvider,
} from '@/features/autokit/tistory/utils/ai/contentModels'
import { ImageStorageNotice } from '@/features/autokit/tistory/components/settings/ImageStorageNotice'
import { getErrorMessage } from '@/features/autokit/tistory/utils/errorMessage'
import { NARRATIVE_STRUCTURES, readNarrativeStructure, type NarrativeStructure } from '@/features/autokit/tistory/utils/news/narrativeStructure'
import { PASTE_MAX, PASTE_MIN } from '@/features/autokit/tistory/utils/news/sourceUrl'
import { sourceWarningNotice } from '@/features/autokit/tistory/utils/news/sourceWarning'

interface CategoryOption {
  id: number
  name: string
  slug: string
}

const SUGGESTED_TOPICS = [
  'AI 콘텐츠 자동화의 미래',
  'SaaS 성장 전략 가이드',
  '스타트업 마케팅 실전 노하우',
  '개인 브랜딩으로 커리어 성장하기',
  '원격 근무 생산성 높이는 법',
  '2026 SEO 완벽 가이드',
]

const TONE_OPTIONS = ['전문적', '친근함', '설득력있는', '격식있는', '위트있는']

// 모델 선택지 — 사용 가능 목록·기본값은 utils/ai/contentModels.ts 한 곳에서 관리(SEO 스튜디오와 같은 목록).
const MODEL_STORAGE_KEY = 'tistory-auto-blog:model-selection'

function normalizeUrl(value: string): string {
  const v = value.trim()
  if (!v || v === '#') return v
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return v
  return 'https://' + v.replace(/^\/+/, '')
}

export default function AiFormPage() {
  return (
    <Suspense fallback={null}>
      <FreshForm />
    </Suspense>
  )
}

// 다른 글감으로 다시 들어오면 새 양식으로 연다(이전 화면이 살아 있어 값이 남는 것을 막는다)
function FreshForm() {
  return <AiFormPageInner key={useSearchParams().toString()} />
}

function AiFormPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [supabase, setSupabase] = useState<ReturnType<typeof createClient> | null>(null)
  const [basePath, setBasePath] = useState('')

  useEffect(() => {
    if (typeof window !== 'undefined') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 후 1회 초기화(서버 렌더/정적 프리렌더 단계에서는 브라우저 값을 쓸 수 없음)
      setSupabase(createClient())
      setBasePath(getBlogBasePath())
    }
  }, [])

  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [categories, setCategories] = useState<CategoryOption[]>([])

  // 폼 입력 상태 (복수 카테고리 지원)
  const [categorySlugs, setCategorySlugs] = useState<string[]>([])
  // /candidates(게시글 주제 수집)에서 "이 주제로 글쓰기"로 넘어온 경우 topic/keywords를 미리 채운다.
  const [topic, setTopic] = useState(() => searchParams.get('topic') ?? '')
  const [tone, setTone] = useState('전문적')
  const [targetAudience, setTargetAudience] = useState('')
  const [narrativeStructure, setNarrativeStructure] = useState<NarrativeStructure>('default')
  const [targetWordCount, setTargetWordCount] = useState(1000)
  const [keywordInput, setKeywordInput] = useState('')
  const [keywords, setKeywords] = useState<string[]>(() => {
    const raw = searchParams.get('keywords')
    return raw ? raw.split(',').map((k) => k.trim()).filter(Boolean) : []
  })
  const [referenceUrls, setReferenceUrls] = useState<string[]>(['', '', ''])
  const [sourcePaste, setSourcePaste] = useState('') // BLK-F4: 원문 붙여넣기(선택)
  const [sourcePasteLink, setSourcePasteLink] = useState('')
  // v1.87: 글감에서 넘어온 경우 출처(원본 주소·모은 날짜·만료일)를 보여 주고 생성 때 함께 저장한다(본인 글감만 — 화면은 RLS, 서버는 user_id로 다시 확인).
  const candidateId = isCandidateId(searchParams.get('candidate')) ? searchParams.get('candidate') : null
  const [postSource, setPostSource] = useState<PostSource | null>(null)
  
  // 나노바나나 AI 이미지 설정 상태
  const [imageModel, setImageModel] = useState<string>(DEFAULT_IMAGE_MODEL)
  // 이미지 장수(1~5): 1번 제목용 + 문단 1~4 순서(2026-10-01)
  const [imageCount, setImageCount] = useState<number>(DEFAULT_IMAGE_COUNT)
  // 본문 생성 플랫폼·모델 (SEO 스튜디오와 같은 선택지)
  const [contentProvider, setContentProvider] = useState<ContentProvider>(DEFAULT_CONTENT_PROVIDER)
  const [contentModel, setContentModel] = useState<string>(getDefaultContentModel(DEFAULT_CONTENT_PROVIDER))

  // 마지막으로 고른 모델을 이 브라우저에 기억한다(편의용, 실패해도 기본값으로 동작).
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(MODEL_STORAGE_KEY) ?? 'null') as { contentProvider?: unknown; contentModel?: unknown; imageModel?: unknown; imageCount?: unknown } | null
      if (saved && isContentProvider(saved.contentProvider)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 후 1회 초기화(서버 렌더/정적 프리렌더 단계에서는 브라우저 값을 쓸 수 없음)
        setContentProvider(saved.contentProvider)
        setContentModel(resolveContentModel(saved.contentProvider, saved.contentModel))
      }
      if (saved?.imageModel) setImageModel(resolveImageModel(saved.imageModel))
      if (saved?.imageCount !== undefined) setImageCount(resolveImageCount(saved.imageCount))
    } catch {}
  }, [])
  useEffect(() => {
    try {
      window.localStorage.setItem(MODEL_STORAGE_KEY, JSON.stringify({ contentProvider, contentModel, imageModel, imageCount }))
    } catch {}
  }, [contentProvider, contentModel, imageModel, imageCount])

  // 추천 링크 (CTA) 및 추가 지시사항
  const [ctaText, setCtaText] = useState('추천링크')
  const [ctaUrl, setCtaUrl] = useState('')
  const [customPrompt, setCustomPrompt] = useState('')
  // 최우선 블로그 지침: 포스팅 방식 선택 (발행 전까지 / 즉시 발행 / 예약 발행)
  const [postingMode, setPostingMode] = useState<'prepare' | 'now' | 'reserve'>('prepare')

  const [loading, setLoading] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase || !candidateId) return
    getCandidateSource(candidateId)
      .then((data) => {
        const source = data ? buildPostSource(data as CandidateRow, (data as CandidateRow).user_id) : null
        setPostSource(source)
        if (source?.url) setReferenceUrls((prev) => (prev.some((u) => u.trim()) ? prev : [source.url as string, prev[1] ?? '', prev[2] ?? '']))
      })
      .catch(() => {})
  }, [supabase, candidateId])

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getUser().then(({ data }) => {
      setUserEmail(data?.user?.email ?? null)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user?.email ?? null)
    })

    // DB에서 카테고리 목록 동적 로드(원본 기본 카테고리 12개는 DB에 없는 번호라 뺐다 — 블로그와 같음)
    listCategories()
      .then((data) => {
        setCategories(data)
        // 첫 접속 시 데이터베이스의 첫번째 카테고리가 포함되도록 기본값 갱신
        setCategorySlugs((prev) => (data.some((c) => prev.includes(c.slug)) || data.length === 0 ? prev : [data[0].slug]))
      })
      .catch(() => {})

    return () => {
      listener?.subscription.unsubscribe()
    }
  }, [supabase])

  const handleToggleCategory = (slug: string) => {
    setCategorySlugs((prev) => {
      if (prev.includes(slug)) {
        // 최소 1개 카테고리는 항상 선택 상태 유지
        if (prev.length <= 1) return prev
        return prev.filter((s) => s !== slug)
      } else {
        return [...prev, slug]
      }
    })
  }

  const handleAddKeyword = (kw: string) => {
    const trimmed = kw.trim()
    if (trimmed && !keywords.includes(trimmed)) {
      setKeywords((prev) => [...prev, trimmed])
    }
    setKeywordInput('')
  }

  const handleRemoveKeyword = (targetKw: string) => {
    setKeywords((prev) => prev.filter((k) => k !== targetKw))
  }

  const handleKeywordKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleAddKeyword(keywordInput)
    }
  }

  const handleUrlChange = (index: number, val: string) => {
    setReferenceUrls((prev) => {
      const copy = [...prev]
      copy[index] = val
      return copy
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!topic.trim()) {
      alert('⚠️ 블로그 주제를 입력해주세요!\n(상단의 [추천 예시 주제] 칩 버튼을 클릭하시면 간편하게 선택하실 수 있습니다.)')
      return
    }
    const pasteLength = sourcePaste.trim().length
    if (pasteLength > 0 && (pasteLength < PASTE_MIN || pasteLength > PASTE_MAX)) {
      alert(`붙여 넣은 원문은 ${PASTE_MIN}~${PASTE_MAX.toLocaleString('ko-KR')}자로 넣어 주세요. (지금 ${pasteLength.toLocaleString('ko-KR')}자)`)
      return
    }

    try {
      setLoading(true)
      setStatusMsg(imageCount === 0 ? 'AI가 본문을 쓰는 중입니다(이미지 없이)...' : `AI 인공지능 모델이 트렌드를 분석하고 AI자동 블로그 및 본문 내용을 토대로 ${imageCount}개의 AI이미지를 생성 중입니다...`)

      const validUrls = referenceUrls.map((u) => normalizeUrl(u)).filter((u) => u.length > 0)

      const payload = {
        topic: topic.trim(),
        candidateId: postSource?.candidateId, // v1.87: 서버가 다시 확인해 출처 저장
        category_slugs: categorySlugs,
        category_slug: categorySlugs[0],
        tone,
        target_audience: targetAudience.trim() || undefined,
        narrative_structure: narrativeStructure,
        target_word_count: targetWordCount,
        keywords,
        reference_urls: validUrls,
        source_paste: sourcePaste.trim() || undefined,
        source_paste_link: sourcePaste.trim() ? normalizeUrl(sourcePasteLink) || undefined : undefined,
        contentProvider,
        contentModel,
        imageModel,
        imageCount,
        cta: (ctaText.trim() || ctaUrl.trim()) ? {
          text: ctaText.trim() || '자세히 보기',
          url: normalizeUrl(ctaUrl) || '#',
        } : undefined,
        custom_prompt: customPrompt.trim() || undefined,
      }

      const res = await fetch('/admin/autokit/tistory/api/auto-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await res.json()

      if (data.code === 'API_KEY_REQUIRED') {
        if (window.confirm(`${data.error}\n\n지금 설정 페이지로 이동할까요?`)) {
          router.push(`${getBlogBasePath()}/settings`)
        }
        return
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'AI 포스팅 생성에 실패했습니다.')
      }

      const notice = sourceWarningNotice(data.sourceWarnings, Boolean(sourcePaste.trim()))
      if (notice?.offerPaste) {
        // 확인 = 이 화면에 남아 「원문 붙여넣기」 칸으로(만든 글은 보관함에 그대로 있음).
        if (window.confirm(notice.message)) {
          setTimeout(() => {
            const box = document.getElementById('source-paste')
            box?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            box?.focus()
          }, 0)
          return
        }
      } else if (notice) {
        window.alert(notice.message)
      }
      const createdId = data.data?.postId || data.postId
      if (createdId) {
        router.push(`${getBlogBasePath()}/posts/${createdId}`)
      } else {
        router.push(`${getBlogBasePath()}/posts`)
      }
    } catch (err) {
      console.error('[AI Form Error]:', err)
      alert(getErrorMessage(err) || 'AI 글 생성 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
      setStatusMsg(null)
    }
  }

  return (
    <div className="bg-slate-50 flex flex-col font-sans ai-form-container">
      {/* 메인 폼 */}
      <div className="flex-1 max-w-3xl w-full mx-auto px-6 py-10">
        <form onSubmit={handleSubmit} autoComplete="off" className="bg-white border border-slate-200 rounded-3xl p-8 shadow-xl space-y-8">
          {/* 타이틀 헤더 */}
          <div className="space-y-2 border-b border-slate-100 pb-6">
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">AI 맞춤 자동 글쓰기</h1>
            <p className="text-sm font-medium text-slate-500">카테고리(복수선택), 주제, AI 이미지 설정 및 추천링크를 지정하시면 최적의 SEO 포스팅이 자동 생성됩니다.</p>
          </div>

          

          {/* ★ 최우선 블로그 지침: 크롬 확장 포스팅 방식 선택 (회원 직접 선택) */}
          <div className="bg-orange-50/80 p-5 rounded-2xl border border-orange-200 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-black text-orange-950 flex items-center gap-1.5 uppercase">
                <span>🚀</span>
                <span>크롬 확장 자동 포스팅 방식 (회원 필수 선택)</span>
              </label>
              <span className="text-[10px] bg-orange-200 text-orange-900 px-2 py-0.5 rounded-full font-extrabold">
                최우선 블로그 지침
              </span>
            </div>
            <p className="text-xs text-orange-800">
              최종 원문과 이미지는 웹에서 완성되며, 선택하신 방식으로 크롬 확장이 티스토리 에디터에 자동 입력합니다.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <label 
                className={`flex flex-col p-3 rounded-xl border-2 cursor-pointer transition-all ${
                  postingMode === 'prepare' 
                    ? 'border-orange-500 bg-white shadow-sm ring-1 ring-orange-500/30' 
                    : 'border-slate-200 bg-white/70 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-black text-slate-900">발행 전까지</span>
                  <input 
                    type="radio" 
                    name="postingMode" 
                    value="prepare" 
                    checked={postingMode === 'prepare'} 
                    onChange={() => setPostingMode('prepare')} 
                    className="accent-orange-600"
                  />
                </div>
                <span className="text-[11px] text-slate-500 leading-tight">서식·이미지 입력만 완료하고 회원이 최종 검수 후 직접 발행</span>
              </label>

              <label 
                className={`flex flex-col p-3 rounded-xl border-2 cursor-pointer transition-all ${
                  postingMode === 'now' 
                    ? 'border-orange-500 bg-white shadow-sm ring-1 ring-orange-500/30' 
                    : 'border-slate-200 bg-white/70 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-black text-slate-900">즉시 포스팅</span>
                  <input 
                    type="radio" 
                    name="postingMode" 
                    value="now" 
                    checked={postingMode === 'now'} 
                    onChange={() => setPostingMode('now')} 
                    className="accent-orange-600"
                  />
                </div>
                <span className="text-[11px] text-slate-500 leading-tight">확장이 글 입력 후 즉시 실제 발행 버튼까지 원클릭 자동 완료</span>
              </label>

              <label 
                className={`flex flex-col p-3 rounded-xl border-2 cursor-pointer transition-all ${
                  postingMode === 'reserve' 
                    ? 'border-orange-500 bg-white shadow-sm ring-1 ring-orange-500/30' 
                    : 'border-slate-200 bg-white/70 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-black text-slate-900">예약 포스팅</span>
                  <input 
                    type="radio" 
                    name="postingMode" 
                    value="reserve" 
                    checked={postingMode === 'reserve'} 
                    onChange={() => setPostingMode('reserve')} 
                    className="accent-orange-600"
                  />
                </div>
                <span className="text-[11px] text-slate-500 leading-tight">지정된 시각에 티스토리 예약 발행으로 확장이 자동 예약 등록</span>
              </label>
            </div>
          </div>

          {/* [상단] 1. 카테고리 복수 선택 섹션 */}
          <div className="space-y-3 bg-slate-50/80 p-5 rounded-2xl border border-slate-200/80">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                <span className="text-base">📁</span>
                <span>포스팅 카테고리 선택 (복수 선택 가능)</span>
              </label>
              <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100">
                {categorySlugs.length}개 선택됨
              </span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {categories.map((cat) => {
                const isSelected = categorySlugs.includes(cat.slug)
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleToggleCategory(cat.slug)}
                    className={`px-4 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-500/30 scale-105'
                        : 'bg-white text-slate-700 hover:bg-blue-50 border border-slate-200'
                    }`}
                  >
                    {isSelected && <span className="text-[10px]">✓</span>}
                    <span>{cat.name}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 2. 주제 및 추천 키워드 입력 */}
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <span>✏️</span>
                <span>블로그 주제 (필수)</span>
              </label>
              <textarea
                rows={3}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="블로그 주제를 입력하세요 (예: 초보자를 위한 블로그 자동화 구축 가이드)"
                style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                className="w-full p-4 rounded-xl focus:outline-none focus:border-indigo-600 transition-colors resize-none text-sm font-extrabold text-black placeholder-slate-400 shadow-sm"
              />
            </div>

            {/* 추천 주제 칩 */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
                <span>💡</span> 추천 예시 주제
              </label>
              <div className="flex flex-wrap gap-2 pt-0.5">
                {SUGGESTED_TOPICS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setTopic(item)}
                    className="px-3 py-1 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-700 text-xs font-semibold rounded-full border border-slate-200 transition-colors cursor-pointer"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 3. 세부 옵션 설정 섹션 */}
          <div className="pt-4 border-t border-slate-100 space-y-6">
            <h2 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
              <span>⚙️</span> 세부 옵션 설정
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* 글 분위기 */}
              <div className="space-y-2">
                <label htmlFor="tistory-tone" className="text-xs font-bold text-slate-700">글 분위기 (Tone)</label>
                <select
                  id="tistory-tone"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3.5 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-extrabold text-black bg-white shadow-sm"
                >
                  {TONE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt} style={{ color: '#000000', backgroundColor: '#ffffff' }}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              {/* 대상 독자 */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700">대상 독자</label>
                <input
                  type="text"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  placeholder="어떤 독자를 위한 글인지 입력하세요 (선택)"
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3.5 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-extrabold text-black placeholder-slate-400 shadow-sm"
                />
              </div>

              {/* 글 전개 구조 (2026-11-22 BLK-F2) */}
              <div className="space-y-2 sm:col-span-2">
                <label htmlFor="narrative-structure" className="text-xs font-bold text-slate-700">글 전개 구조</label>
                <select
                  id="narrative-structure"
                  value={narrativeStructure}
                  onChange={(e) => setNarrativeStructure(readNarrativeStructure(e.target.value))}
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3.5 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-extrabold text-black bg-white shadow-sm"
                >
                  {NARRATIVE_STRUCTURES.map((item) => (
                    <option key={item.key} value={item.key} style={{ color: '#000000', backgroundColor: '#ffffff' }}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500">
                  {NARRATIVE_STRUCTURES.find((item) => item.key === narrativeStructure)?.hint} 소제목 4개·분량은 그대로이고 글을 풀어 가는 순서만 바뀝니다.
                </p>
              </div>
            </div>

            {/* 분량 선택 */}
            <div className="space-y-2">
              <div className="flex justify-between items-center text-xs font-bold text-slate-700">
                <label htmlFor="tistory-word-count">원하는 분량 (단어 수)</label>
                <span className="text-indigo-600">{targetWordCount.toLocaleString()} 단어</span>
              </div>
              <input
                id="tistory-word-count"
                type="range"
                min={500}
                max={2000}
                step={250}
                value={targetWordCount}
                onChange={(e) => setTargetWordCount(Number(e.target.value))}
                className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
              />
              <div className="flex justify-between text-[11px] text-slate-400 font-medium pt-1">
                <span>500 (간결함)</span>
                <span>1,000 (표준)</span>
                <span>2,000 (상세 가이드)</span>
              </div>
            </div>

            {/* 검색 키워드 */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700">검색 키워드 (SEO Keywords)</label>
              <input
                type="text"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                onKeyDown={handleKeywordKeyDown}
                placeholder="키워드 입력 후 Enter (선택)"
                style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                className="w-full p-3.5 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-extrabold text-black placeholder-slate-400 shadow-sm"
              />
              {keywords.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-2">
                  {keywords.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-lg border border-indigo-200"
                    >
                      #{kw}
                      <button
                        type="button"
                        onClick={() => handleRemoveKeyword(kw)}
                        className="text-indigo-400 hover:text-indigo-800 font-bold text-xs"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* v1.87 글감 출처 */}
            {postSource && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-slate-700">
                <p className="font-bold text-slate-900">📎 글감 출처 · {SOURCE_KIND_LABELS[postSource.kind]}</p>
                <p className="mt-1 break-all">{postSource.url ? <a href={postSource.url} target="_blank" rel="noreferrer noopener" className="text-blue-700 underline">{postSource.label}</a> : postSource.label}</p>
                <p className="mt-1 text-slate-500">모은 날 {new Date(postSource.collectedAt).toLocaleDateString('ko-KR')} · {new Date(postSource.expiresAt).toLocaleDateString('ko-KR')}까지 보관 · 이 글을 만들면 출처가 글에 함께 저장됩니다(티스토리 본문에는 넣지 않음)</p>
              </div>
            )}
            {/* 참고 웹페이지 링크 */}
            <div className="space-y-2">
              <div className="flex justify-between items-center text-xs font-bold text-slate-700">
                <span>참고 웹페이지 링크 (Reference URLs)</span>
                <span className="text-slate-400 font-normal">최대 3개</span>
              </div>
              <div className="space-y-2">
                {referenceUrls.map((url, idx) => (
                  <input
                    key={idx}
                    type="text"
                    name={`ref_no_autofill_${idx + 1}`}
                    autoComplete="new-password"
                    value={url}
                    onChange={(e) => handleUrlChange(idx, e.target.value)}
                    onBlur={(e) => handleUrlChange(idx, normalizeUrl(e.target.value))}
                    inputMode="url"
                    placeholder={`https://example.com/reference-${idx + 1}`}
                    style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                    className="w-full p-3.5 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-extrabold text-black placeholder-slate-400 shadow-sm"
                  />
                ))}
              </div>
              <p className="text-xs text-slate-500">유튜브 영상 주소를 넣으면 관리자 공용 Gemini API 키로 영상 내용을 읽어 글의 근거로 씁니다(영상 1개당 Gemini 요금 별도). 주소가 .pdf로 끝나면 PDF의 글자를 읽어 근거로 씁니다(3MB 이하, 그림으로 된 PDF는 「원문 붙여넣기」 이용). 다른 웹 주소는 지금처럼 참고 주소로만 전달됩니다.</p>
            </div>
            {/* BLK-F4: 원문 붙여넣기(선택) — 읽기 어려운 자료를 직접 근거로 넣는다 */}
            <div className="space-y-2">
              <div className="flex justify-between items-center text-xs font-bold text-slate-700">
                <label htmlFor="source-paste">원문 붙여넣기 (선택)</label>
                <span className="text-slate-400 font-normal">{sourcePaste.trim().length.toLocaleString('ko-KR')} / {PASTE_MAX.toLocaleString('ko-KR')}자</span>
              </div>
              <textarea
                id="source-paste"
                value={sourcePaste}
                onChange={(e) => setSourcePaste(e.target.value)}
                rows={5}
                maxLength={PASTE_MAX}
                placeholder="기사·자료·영상 자막처럼 글의 근거로 쓸 원문을 붙여 넣으세요(100자 이상). 비워 두면 쓰지 않습니다."
                style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                className="w-full p-3.5 rounded-xl focus:outline-none focus:border-indigo-600 text-sm text-black placeholder-slate-400 shadow-sm"
              />
              {sourcePaste.trim() && (
                <input
                  type="text"
                  value={sourcePasteLink}
                  onChange={(e) => setSourcePasteLink(e.target.value)}
                  onBlur={(e) => setSourcePasteLink(normalizeUrl(e.target.value))}
                  inputMode="url"
                  aria-label="붙여 넣은 원문의 출처 주소(선택)"
                  placeholder="출처 주소(선택) https://..."
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm text-black placeholder-slate-400 shadow-sm"
                />
              )}
            </div>
          </div>

          {/* 4. 본문 생성 설정 · 이미지 생성 설정 — 네이버 블로그 SEO 스튜디오의 "본문 생성 설정" 카드와 같은 레이아웃(2026-10-01) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3" aria-label="본문 생성 모델 선택">
            <div>
              <p className="text-sm font-extrabold text-slate-900">본문 생성 설정 · {findContentModel(contentModel)?.name ?? CONTENT_PROVIDER_LABELS[contentProvider]}</p>
              <p className="text-xs font-bold text-slate-700 mt-0.5">아래 생성 버튼을 누를 때 제목과 블로그(원문) 본문에 적용됩니다.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-orange-100 bg-orange-50/40 p-4">
              <div className="space-y-1.5">
                <label htmlFor="content-provider-selector" className="text-xs font-bold text-slate-700">본문 생성 플랫폼</label>
                <select
                  id="content-provider-selector"
                  value={contentProvider}
                  onChange={(e) => {
                    const provider = e.target.value as ContentProvider
                    setContentProvider(provider)
                    setContentModel(getDefaultContentModel(provider))
                  }}
                  disabled={loading}
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black bg-white shadow-sm"
                >
                  {CONTENT_PROVIDERS.map((provider) => (
                    <option key={provider} value={provider} style={{ color: '#000000', backgroundColor: '#ffffff' }}>
                      {CONTENT_PROVIDER_LABELS[provider]}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">선택한 플랫폼에 등록한 관리자 공용 API 키를 사용합니다.</p>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="content-model-selector" className="text-xs font-bold text-slate-700">본문 생성 모델</label>
                <select
                  id="content-model-selector"
                  value={contentModel}
                  onChange={(e) => setContentModel(e.target.value)}
                  disabled={loading}
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black bg-white shadow-sm"
                >
                  {getContentModels(contentProvider).map((m) => (
                    <option key={m.value} value={m.value} style={{ color: '#000000', backgroundColor: '#ffffff' }}>
                      {contentModelLabel(m)}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">선택한 모델로 완성형 블로그(원문)를 생성합니다.</p>
                {contentProvider === 'openai' && <div className="text-xs text-slate-600"><details title={openAIModelTierHint(contentModel)}><summary>모델 성격: {openAIModelBadge(contentModel)} ⓘ</summary><p>{openAIModelTierHint(contentModel)}</p></details><p>{openAIModelNotice(contentModel)}</p></div>}
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3" aria-label="이미지 생성 모델 선택">
            <div>
              <p className="text-sm font-extrabold text-slate-900">이미지 생성 설정 · {findImageModel(imageModel)?.name ?? IMAGE_PROVIDER_LABEL}</p>
              <p className="text-xs font-bold text-slate-700 mt-0.5">고른 장수만큼 실사 이미지를 만듭니다 — 1번은 글 전체를 대표하는 제목용, 나머지는 문단을 나눠 맡아 그 문단의 핵심 문장을 표현합니다.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-orange-100 bg-orange-50/40 p-4">
              <div className="space-y-1.5">
                <label htmlFor="image-provider-selector" className="text-xs font-bold text-slate-700">이미지 생성 플랫폼</label>
                <select
                  id="image-provider-selector"
                  value="gemini"
                  disabled
                  style={{ color: '#000000', backgroundColor: '#f8fafc', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl text-sm font-semibold text-black shadow-sm"
                >
                  <option value="gemini">{IMAGE_PROVIDER_LABEL}</option>
                </select>
                <p className="text-[11px] text-slate-500">설정에 등록한 관리자 공용 Google Gemini API 키를 사용합니다.</p>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="image-model-selector" className="text-xs font-bold text-slate-700">이미지 생성 모델</label>
                <select
                  id="image-model-selector"
                  value={imageModel}
                  onChange={(e) => setImageModel(e.target.value)}
                  disabled={loading}
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black bg-white shadow-sm"
                >
                  {IMAGE_MODEL_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value} style={{ color: '#000000', backgroundColor: '#ffffff' }}>
                      {imageModelLabel(m)}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">해상도가 높을수록 생성 시간과 비용이 늘어납니다.</p>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="image-count-selector" className="text-xs font-bold text-slate-700">이미지 장수</label>
                <select
                  id="image-count-selector"
                  value={imageCount}
                  onChange={(e) => setImageCount(resolveImageCount(e.target.value))}
                  disabled={loading}
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black bg-white shadow-sm"
                >
                  {IMAGE_COUNT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value} style={{ color: '#000000', backgroundColor: '#ffffff' }}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">
                  1번은 글 전체 내용을 대표하는 제목용 이미지(요약 아래)이고, 나머지는 문단 4개를 나눠 맡아 각자 맡은 문단의 핵심 내용을 그립니다(각 묶음 첫 소제목 아래). 장수가 많을수록 생성 시간과 비용이 늘어납니다.
                </p>
              </div>
            </div>

            <ImageStorageNotice compact />
          </section>

          {/* 5. 추천/홍보 링크 섹션 (CTA) */}
          <div className="space-y-3 bg-indigo-50/60 p-5 rounded-2xl border border-indigo-100">
            <label className="text-xs font-bold text-indigo-900 uppercase tracking-wider flex items-center gap-2">
              <span className="text-base">🔗</span>
              <span>하단 추천/홍보 링크 지정 (CTA - 행동 유도 버튼)</span>
            </label>
            <p className="text-xs text-indigo-700">글 하단에 본문과 어우러지는 추천 상품/서비스/자료 다운로드 링크 박스가 삽입됩니다.</p>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">추천 버튼 문구</label>
                <input
                  type="text"
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  placeholder="예: 무료 전자책 가이드 다운로드"
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-extrabold text-black placeholder-slate-400 shadow-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">추천 대상 URL</label>
                <input
                  type="text"
                  inputMode="url"
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                  onBlur={(e) => setCtaUrl(normalizeUrl(e.target.value))}
                  placeholder="https://example.com/offer"
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-extrabold text-black placeholder-slate-400 shadow-sm"
                />
              </div>
            </div>
          </div>

          {/* 6. 추가 지시사항 */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700">추가 지시사항 (Custom Prompt)</label>
            <textarea
              rows={3}
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder="꼭 다뤄야 할 내용, 피해야 할 내용, 특정 브랜드/서비스 언급 등 (선택)"
              style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
              className="w-full p-4 rounded-xl focus:outline-none focus:border-indigo-600 transition-colors resize-none text-sm font-extrabold text-black placeholder-slate-400 shadow-sm"
            />
          </div>

          {/* 상태 메시지 */}
          {statusMsg && (
            <div className="p-4 bg-indigo-50 border border-indigo-200 rounded-2xl text-xs font-bold text-indigo-700 flex items-center gap-2 animate-pulse">
              <span className="text-base">🚀</span>
              <span>{statusMsg}</span>
            </div>
          )}

          {/* 제출 버튼 */}
          <div className="pt-4">
            <button
              type="submit"
              disabled={loading}
              className="w-full py-4 btn-3d-orange disabled:opacity-50 text-white font-extrabold text-base rounded-2xl cursor-pointer flex items-center justify-center gap-2 disabled:cursor-not-allowed shadow-xl"
            >
              {loading ? (
                <>
                  <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
                  </svg>
                  <span>AI 글 생성 및 분석 진행 중...</span>
                </>
              ) : (
                <span>✨ AI 글 생성 및 티스토리 원고 완성</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
