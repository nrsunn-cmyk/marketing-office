'use client'


import { ImageStorageNotice } from '@/features/autokit/tistory/components/settings/ImageStorageNotice'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/features/autokit/tistory/utils/supabase/client'
import { listCandidates, listCategories, moveCandidates } from '@/features/autokit/tistory/data-actions'
import { getBlogBasePath, getBlogAuthPath } from '@/features/autokit/tistory/utils/basePath'
import CategoryManagementModal from '@/features/autokit/tistory/components/CategoryManagementModal'
import ShortsSearch from '@/features/autokit/tistory/components/candidates/ShortsSearch'
import { getErrorMessage } from '@/features/autokit/tistory/utils/errorMessage'
import { clearCollectDraft, saveCollectDraft, takeCollectDraft } from '@/features/autokit/tistory/utils/collectDraft'
import { createMemberScreenGate, type MemberTicket } from '@/features/autokit/tistory/utils/memberScreenGate'
import { validatePerplexitySetting } from '@/features/autokit/tistory/utils/ai/perplexityModels'
import { PERPLEXITY_MODE_INFO } from '@/features/autokit/tistory/utils/ai/perplexityModeInfo'
import { readSavedPerplexitySetting } from '@/features/autokit/tistory/utils/ai/perplexitySetting'

interface Candidate {
  id: string
  source_type: 'http' | 'rss' | 'perplexity'
  source_input: string
  title: string
  summary: string
  keywords: string[]
  category_id: number | null
  created_at: string
}

interface CategoryOption {
  id: number
  name: string
  slug: string
}

interface NewsblurFeed {
  id: string
  title: string
  link: string
}

type Method = 'http' | 'rss' | 'perplexity' | 'shorts'

// 유튜브 쇼츠 떡상 분석(v1.66)으로 저장한 주제는 DB 변경 없이 source_type='http', source_input=쇼츠 주소로 저장되어 있다.
type BrowserSupabase = ReturnType<typeof createClient>
type AuthUserResult = { data: { user: { id: string; email?: string | null } | null } }
type CollectRequest = { body: Record<string, unknown>; headers?: Record<string, string> }
// 회원이 설정·결제 쪽에서 고쳐야 하는 Perplexity 오류 코드(utils/ai/perplexityErrors.ts). 한도·일시 오류는 잠시 뒤 다시 누르면 된다.
const SETTINGS_FIX_CODES = new Set(['auth', 'balance', 'tier', 'tier_or_balance', 'forbidden', 'setting'])
// 탭 저장소(설정 왕복 동안만 입력 초안 보관). 쓸 수 없는 환경이면 null.
const tabStorage = () => { try { return window.sessionStorage } catch { return null } }

const SHORTS_URL_PATTERN = /^https:\/\/www\.youtube\.com\/shorts\/[\w-]{11}$/
const isShortsCandidate = (candidate: { source_input: string }) => SHORTS_URL_PATTERN.test(candidate.source_input)

const METHOD_LABELS: Record<Method, string> = {
  http: 'HTTP (URL 지정)',
  rss: 'RSS (NewsBlur 구독 피드)',
  perplexity: 'Perplexity (트렌드 검색)',
  shorts: '유튜브 쇼츠 떡상 분석',
}

const SOURCE_LABELS: Record<Method, string> = {
  http: 'HTTP',
  rss: 'RSS',
  perplexity: 'Perplexity',
  shorts: '유튜브 쇼츠',
}

export default function CandidatesPage() {
  const router = useRouter()
  const [supabase, setSupabase] = useState<BrowserSupabase | null>(null)
  const [basePath, setBasePath] = useState('')
  // 2026-11-26 Master msg_0250056eceab: 이 화면의 주인 회원. 회원이 바뀌거나 로그아웃하면 이전 회원 자료를 지우고, 늦은 이전 회원 응답은 버린다.
  const gateRef = useRef(createMemberScreenGate())

  useEffect(() => {
    if (typeof window !== 'undefined') {
      // 서버 렌더에서는 브라우저 클라이언트를 만들 수 없어 마운트 후 한 번만 초기화한다.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSupabase(createClient())
      setBasePath(getBlogBasePath())
    }
  }, [])

  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [userId, setUserId] = useState('')
  // 설정에서 고른 Perplexity 검색 방식(브라우저 저장). 저장이 없으면 지금 Sonar.
  const [perplexityModeLabel, setPerplexityModeLabel] = useState('')
  const [loading, setLoading] = useState(true)
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [categories, setCategories] = useState<CategoryOption[]>([])
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [showCategoryModal, setShowCategoryModal] = useState(false)
  // 체크박스로 선택한 후보를 한꺼번에(또는 1건만 골라 개별로) 다른 카테고리로 옮기는 상태
  // (naver-cafe-poster/candidates와 동일한 방식, 2026-09-16 요청: "개별 셀렉트 방식보단
  // 좌측 체크박스 형태로 일괄 및 개별로 카테고리 분류할수 있도록").
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [moveCategoryId, setMoveCategoryId] = useState('')
  const [isMoving, setIsMoving] = useState(false)
  const [moveMsg, setMoveMsg] = useState<string | null>(null)

  const [method, setMethod] = useState<Method>('http')
  const [collecting, setCollecting] = useState(false)
  const activeCollect = useRef<MemberTicket | null>(null)
  const [resultMsg, setResultMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  // 2026-11-26 BLOG-PPLX-TIER-A: 서버가 돌려준 오류 코드(키·잔액·등급·권한이면 설정으로 이동 링크). 입력한 주제·카테고리는 그대로 둔다.
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [collectCategoryId, setCollectCategoryId] = useState('')

  const [httpUrl, setHttpUrl] = useState('')
  const [perplexityTopic, setPerplexityTopic] = useState('')

  const [newsblurConnected, setNewsblurConnected] = useState(false)
  const [newsblurUsername, setNewsblurUsername] = useState<string | null>(null)
  const [newsblurFeeds, setNewsblurFeeds] = useState<NewsblurFeed[]>([])
  const [newsblurLoadError, setNewsblurLoadError] = useState<string | null>(null)
  const [selectedFeedId, setSelectedFeedId] = useState('')
  const [nbUsernameInput, setNbUsernameInput] = useState('')
  const [nbPasswordInput, setNbPasswordInput] = useState('')
  const [nbSaving, setNbSaving] = useState(false)

  const loadCandidates = async (_sb: BrowserSupabase, _userId: string, ticket: MemberTicket | null) => {
    const data = await listCandidates()
    if (!gateRef.current.isCurrent(ticket)) return
    setCandidates(data ?? [])
  }

  const loadCategories = async (_sb: BrowserSupabase, ticket: MemberTicket | null) => {
    const data = await listCategories()
    if (!gateRef.current.isCurrent(ticket)) return
    setCategories(data ?? [])
  }

  const loadNewsblurFeeds = async (ticket: MemberTicket | null) => {
    try {
      const res = await fetch('/admin/autokit/tistory/api/newsblur-account/feeds')
      const data = await res.json()
      if (!gateRef.current.isCurrent(ticket)) return
      setNewsblurConnected(!!data.connected)
      setNewsblurUsername(data.username ?? null)
      setNewsblurFeeds(data.feeds ?? [])
      setNewsblurLoadError(data.error ?? null)
      if (data.feeds?.length > 0) setSelectedFeedId(data.feeds[0].id)
    } catch {
      if (!gateRef.current.isCurrent(ticket)) return
      setNewsblurLoadError('NewsBlur 연결 상태를 확인하지 못했습니다.')
    }
  }

  // 이전 회원의 후보·카테고리·입력·선택·결과·연결 표시를 모두 비운다(회원 전환·로그아웃 때만).
  const resetScreen = () => {
    gateRef.current.markDisplayed(null)
    setLoading(true)
    setUserEmail(null)
    setUserId('')
    setPerplexityModeLabel('')
    setCandidates([])
    setCategories([])
    setCategoryFilter('all')
    setShowCategoryModal(false)
    setDeletingId(null)
    setSelectedIds(new Set())
    setMoveCategoryId('')
    setIsMoving(false)
    setMoveMsg(null)
    setMethod('http')
    activeCollect.current = null
    setCollecting(false)
    setResultMsg(null)
    setErrorMsg(null)
    setErrorCode(null)
    setCollectCategoryId('')
    setHttpUrl('')
    setPerplexityTopic('')
    setNewsblurConnected(false)
    setNewsblurUsername(null)
    setNewsblurFeeds([])
    setNewsblurLoadError(null)
    setSelectedFeedId('')
    setNbUsernameInput('')
    setNbPasswordInput('')
    setNbSaving(false)
  }

  // 확인된 회원의 화면을 채운다(그 회원 초안만 복원, 그 회원 자료만 한 번 조회).
  const enterMember = async (sb: BrowserSupabase, user: { id: string; email?: string | null }, ticket: MemberTicket | null) => {
    // 화면에 다른 회원 자료가 남아 있으면 새 회원 요청·표시 전에 먼저 지운다(Master msg_7c0e0a98edba).
    const shown = gateRef.current.displayed()
    if (shown !== null && shown !== user.id) resetScreen()
    gateRef.current.markDisplayed(user.id)
    setUserEmail(user.email ?? null)
    setUserId(user.id)
    const pplx = validatePerplexitySetting(readSavedPerplexitySetting(user.id))
    setPerplexityModeLabel(pplx.ok ? PERPLEXITY_MODE_INFO[pplx.mode].label + (pplx.mode === 'search_model' ? ` · ${pplx.model}` : '') : '설정 확인 필요')
    // 설정에서 돌아온 경우: 같은 회원의 입력 초안을 한 번만 채운다(수집은 회원이 다시 눌러야 실행).
    const restored = takeCollectDraft(tabStorage(), user.id, Date.now())
    if (restored) {
      setMethod(restored.method)
      setPerplexityTopic(restored.topic)
      setCollectCategoryId(restored.categoryId)
    }
    await Promise.all([loadCandidates(sb, user.id, ticket), loadCategories(sb, ticket), loadNewsblurFeeds(ticket)])
    if (gateRef.current.isCurrent(ticket)) setLoading(false)
  }

  useEffect(() => {
    if (!supabase) return
    // 2026-11-26 Master msg_b1eef0fe9d9c: 조회 시작 표와 대조 — 그사이 인증 이벤트가 오면 늦은 결과(회원·로그인 이동)를 버리고 이벤트 쪽을 따른다.
    const initial = gateRef.current.beginInitial()
    supabase.auth.getUser().then(async ({ data }: AuthUserResult) => {
      const user = data?.user ?? null
      const decision = gateRef.current.acceptInitial(initial, user?.id ?? null)
      const ticket = gateRef.current.ticket()
      const plan = gateRef.current.planAfterAuth(decision, user?.id ?? null, ticket)
      if (plan.reset) resetScreen()
      if (plan.redirect) {
        router.push(`${getBlogAuthPath()}?redirect=${getBlogBasePath()}/candidates`)
        return
      }
      if (plan.enter && user) await enterMember(supabase, user, ticket)
    })
  }, [supabase, router]) // eslint-disable-line react-hooks/exhaustive-deps -- 마운트·클라이언트 준비 때 한 번

  // 열린 화면에서 로그인 상태가 바뀌면(다른 회원으로 로그인·로그아웃) 이전 회원 화면을 지운다. 같은 회원 토큰 갱신은 그대로 둔다.
  useEffect(() => {
    if (!supabase) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // 콜백 안에서는 판단만 하고 다른 auth 호출·대기는 하지 않는다(재진입 회피). 실제 작업은 다음 차례로 미룬다.
      const user = session?.user ?? null
      const decision = gateRef.current.onAuthChange(event, user?.id ?? null)
      if (decision === 'keep') return
      const ticket = gateRef.current.ticket()
      setTimeout(() => {
        // 실행 시점의 최신 상태로 계획: 화면에 그려진 회원이 지금 회원과 다르면 먼저 초기화(로그인 이동 여부와 분리),
        // 로그인 이동은 아는 회원이 없을 때만(늦은 이동 차단), 진입은 최신 ticket일 때만(first·switch 모두).
        const plan = gateRef.current.planAfterAuth(decision, user?.id ?? null, ticket)
        if (plan.reset) resetScreen()
        if (plan.redirect) {
          router.push(`${getBlogAuthPath()}?redirect=${getBlogBasePath()}/candidates`)
          return
        }
        if (plan.enter && user) void enterMember(supabase, user, ticket)
      }, 0)
    })
    return () => subscription.unsubscribe()
  }, [supabase, router]) // eslint-disable-line react-hooks/exhaustive-deps -- 구독은 클라이언트당 한 번

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleMoveSelected = async () => {
    if (selectedIds.size === 0 || !supabase) return
    const ticket = gateRef.current.ticket()
    setIsMoving(true)
    setMoveMsg(null)
    const categoryId = moveCategoryId === '' ? null : Number(moveCategoryId)
    const ids = Array.from(selectedIds)
    const error = await moveCandidates(ids, categoryId)
    if (!gateRef.current.isCurrent(ticket)) return
    if (error) {
      setMoveMsg(error)
    } else {
      setCandidates((prev) => prev.map((c) => (ids.includes(c.id) ? { ...c, category_id: categoryId } : c)))
      setSelectedIds(new Set())
      setMoveMsg(`${ids.length}건을 이동했습니다.`)
    }
    setIsMoving(false)
  }

  const handleCollect = async (
    endpoint: string,
    prepare: (ticket: MemberTicket) => CollectRequest | null | Promise<CollectRequest | null>,
  ) => {
    const ticket = gateRef.current.ticket()
    if (!ticket || ticket.owner !== userId || activeCollect.current) return
    // React 상태가 화면에 반영되기 전에도 연속 제출을 막는다.
    activeCollect.current = ticket
    setCollecting(true)
    setResultMsg(null)
    setErrorMsg(null)
    setErrorCode(null)
    try {
      const request = await prepare(ticket)
      if (!request || !gateRef.current.isCurrent(ticket)) return
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...request.headers },
        body: JSON.stringify(request.body),
      })
      const data = await res.json()
      if (!gateRef.current.isCurrent(ticket)) return // 그사이 회원이 바뀌었으면 이전 회원 결과를 보여 주지 않는다
      if (!res.ok || !data.success) {
        setErrorCode(typeof data.code === 'string' ? data.code : null)
        throw new Error(data.error || '수집에 실패했습니다.')
      }
      setResultMsg(`블로그 주제 ${data.count}건을 수집했습니다.`)
      clearCollectDraft(tabStorage())
      if (supabase) await loadCandidates(supabase, ticket.owner, ticket)
    } catch (err) {
      if (!gateRef.current.isCurrent(ticket)) return
      setErrorMsg(getErrorMessage(err) || '알 수 없는 오류가 발생했습니다.')
    } finally {
      if (activeCollect.current === ticket) {
        activeCollect.current = null
        if (gateRef.current.isCurrent(ticket)) setCollecting(false)
      }
    }
  }

  const handleHttpSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!httpUrl.trim()) return
    void handleCollect('/admin/autokit/tistory/api/candidates/http', () => ({
      body: { url: httpUrl.trim(), categoryId: collectCategoryId || undefined },
    }))
  }

  const handleRssSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedFeedId) return
    const feed = newsblurFeeds.find((f) => f.id === selectedFeedId)
    void handleCollect('/admin/autokit/tistory/api/candidates/rss', () => ({
      body: {
        feedId: selectedFeedId,
        feedTitle: feed?.title ?? '',
        categoryId: collectCategoryId || undefined,
      },
    }))
  }

  const saveDraftBeforeSettings = () => {
    saveCollectDraft(tabStorage(), userId, { method, topic: perplexityTopic, categoryId: collectCategoryId }, Date.now())
  }

  const handlePerplexitySubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!perplexityTopic.trim() || !supabase) return
    return handleCollect('/admin/autokit/tistory/api/candidates/perplexity', async ticket => {
      // 로그인 검사 도중 회원이 바뀌면 이전 회원의 입력과 설정으로 요청하지 않는다.
      const current = (await supabase.auth.getUser().catch(() => ({ data: null }))).data?.user
      if (!gateRef.current.isCurrent(ticket)) return null
      if (current?.id !== userId) {
        setPerplexityModeLabel('')
        setErrorMsg('로그인한 계정이 바뀌었습니다. 화면을 새로고침한 뒤 다시 시도해 주세요.')
        return null
      }
      const saved = readSavedPerplexitySetting(userId)
      const check = validatePerplexitySetting(saved)
      if (!check.ok) {
        setErrorCode('setting')
        setErrorMsg(check.error)
        return null
      }
      return {
        body: {
          topic: perplexityTopic.trim(),
          categoryId: collectCategoryId || undefined,
          ...(saved === null ? {} : { perplexitySetting: saved }),
        },
        headers: { 'x-expected-member': userId },
      }
    })
  }

  const handleNewsblurConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    setNbSaving(true)
    setNewsblurLoadError(null)
    try {
      const res = await fetch('/admin/autokit/tistory/api/newsblur-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: nbUsernameInput.trim(), password: nbPasswordInput.trim() }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'NewsBlur 계정 연결에 실패했습니다.')
      }
      setNbUsernameInput('')
      setNbPasswordInput('')
      await loadNewsblurFeeds(gateRef.current.ticket())
    } catch (err) {
      setNewsblurLoadError(getErrorMessage(err) || 'NewsBlur 계정 연결에 실패했습니다.')
    } finally {
      setNbSaving(false)
    }
  }

  const handleNewsblurDisconnect = async () => {
    if (!confirm('NewsBlur 연결을 해제하시겠습니까?')) return
    await fetch('/admin/autokit/tistory/api/newsblur-account', { method: 'DELETE' })
    setNewsblurConnected(false)
    setNewsblurUsername(null)
    setNewsblurFeeds([])
  }

  const handleDelete = async (id: string) => {
    const ticket = gateRef.current.ticket()
    setDeletingId(id)
    try {
      const res = await fetch(`/admin/autokit/tistory/api/candidates/${id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!gateRef.current.isCurrent(ticket)) return
      if (!res.ok || !data.success) throw new Error(data.error || '삭제에 실패했습니다.')
      setCandidates((prev) => prev.filter((c) => c.id !== id))
    } catch (err) {
      alert(getErrorMessage(err) || '삭제 중 오류가 발생했습니다.')
    } finally {
      setDeletingId(null)
    }
  }

  const sourceCounts: Record<Method, number> = { http: 0, rss: 0, perplexity: 0, shorts: 0 }
  for (const c of candidates) sourceCounts[isShortsCandidate(c) ? 'shorts' : c.source_type] += 1
  const savedShortsSources = candidates.filter(isShortsCandidate).map((c) => c.source_input)

  const filteredCandidates = candidates.filter((c) => {
    if (categoryFilter === 'all') return true
    if (categoryFilter === 'uncategorized') return c.category_id === null
    return c.category_id === Number(categoryFilter)
  })

  const categoryNameById = new Map(categories.map((cat) => [cat.id, cat.name]))

  return (
    <div className="bg-slate-50 flex flex-col font-sans">
      <div className="flex-1 max-w-3xl w-full mx-auto px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">게시글 주제 수집</h1>
          <Link href={`${basePath}/write/ai-form`} className="text-sm font-semibold text-blue-600 hover:underline">
            수집 없이 바로 글쓰기 →
          </Link>
        </div>
        <p className="text-sm font-medium text-slate-500 mb-6">
          HTTP(특정 URL), RSS(NewsBlur 구독 피드), Perplexity(트렌드 검색), 유튜브 쇼츠 떡상 분석 중 하나를 선택해서 블로그에 올릴
          주제와 SEO 키워드 후보를 수집합니다.
        </p>

        <div className="mb-6">
          <ImageStorageNotice compact />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {(Object.keys(sourceCounts) as Method[]).map((type) => (
            <div key={type} className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-2xl font-extrabold text-slate-900">{sourceCounts[type]}</div>
              <div className="mt-1 text-xs font-semibold text-slate-500">{SOURCE_LABELS[type]}로 수집</div>
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm mb-6">
          <h2 className="mb-3 text-sm font-bold text-slate-900">📋 글감 수집 · 카테고리 사용법</h2>
          <ol className="list-inside list-decimal space-y-2 text-sm text-slate-600">
            <li>
              <strong>카테고리 관리</strong>에서 후보를 분류할 카테고리를 미리 만들어두면(블로그
              게시글 카테고리와 동일한 목록을 공유합니다), 아래에서 <strong>HTTP/RSS/Perplexity/유튜브 쇼츠</strong>
              중 하나를 고르고 <strong>수집할 카테고리</strong>를 지정해 블로그 주제 후보를
              수집합니다.
            </li>
            <li>
              <strong>카테고리 필터</strong>로 원하는 카테고리의 후보만 모아볼 수 있습니다.
            </li>
            <li>
              이미 수집된 후보는 카드 왼쪽 체크박스로 1건만 선택하거나 여러 건을 한꺼번에 선택한
              뒤, <strong>카테고리 이동</strong> 드롭다운에서 옮길 카테고리를 고르고
              <strong>&quot;선택한 후보 이동&quot;</strong>을 누르면 개별/일괄 재분류됩니다.
            </li>
            <li>
              마음에 드는 후보를 찾으면 <strong>&quot;이 주제로 글쓰기&quot;</strong>를 눌러 AI
              글쓰기로 넘어갑니다.
            </li>
          </ol>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm mb-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">🗂 카테고리 관리</h2>
            <button
              type="button"
              onClick={() => setShowCategoryModal(true)}
              className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-600 hover:bg-indigo-100"
            >
              ⚙️ 카테고리 추가·수정·삭제
            </button>
          </div>
          {categories.length === 0 ? (
            <p className="text-xs text-slate-500">
              등록된 카테고리가 없습니다. 위 버튼을 눌러 후보를 분류할 카테고리를 만들어보세요.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => (
                <span key={cat.id} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                  {cat.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm mb-8">
          <div className="mb-4 flex flex-wrap gap-2 border-b border-slate-100 pb-4">
            {(Object.keys(METHOD_LABELS) as Method[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMethod(m)
                  setResultMsg(null)
                  setErrorMsg(null)
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  method === m ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {METHOD_LABELS[m]}
              </button>
            ))}
          </div>

          <div className="mb-4">
            <label className="mb-1 block text-xs font-bold text-slate-700">수집할 카테고리</label>
            <select aria-label="수집할 카테고리"
              value={collectCategoryId}
              onChange={(e) => setCollectCategoryId(e.target.value)}
              style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
              className="w-full p-2.5 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black shadow-sm"
            >
              <option value="">카테고리 없음</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          {method === 'http' && (
            <form onSubmit={handleHttpSubmit} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">대상 페이지 URL</label>
                <input
                  type="url"
                  required
                  value={httpUrl}
                  onChange={(e) => setHttpUrl(e.target.value)}
                  placeholder="https://example.com/article/123"
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black placeholder-slate-400 shadow-sm"
                />
                <p className="mt-1 text-xs text-slate-500">
                  특정 게시글 URL이면 그 글로 1건, 카테고리/목록 페이지 URL이면 그 안의 게시글 중 무작위로
                  최대 5건을 골라 각각 블로그 주제를 생성합니다.
                </p>
              </div>
              <button
                type="submit"
                disabled={collecting}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-bold rounded-xl shadow-md shadow-blue-500/20 transition-all"
              >
                {collecting ? '수집 중...' : '이 페이지로 주제 생성'}
              </button>
            </form>
          )}

          {method === 'rss' &&
            (!newsblurConnected ? (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">
                  NewsBlur(newsblur.com) 계정을 연결하면 구독 중인 피드 목록을 불러와서 고를 수 있습니다.
                </p>
                <form onSubmit={handleNewsblurConnect} className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">NewsBlur 아이디</label>
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      value={nbUsernameInput}
                      onChange={(e) => setNbUsernameInput(e.target.value)}
                      style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                      className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black shadow-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">NewsBlur 비밀번호</label>
                    <input
                      type="password"
                      required
                      autoComplete="off"
                      value={nbPasswordInput}
                      onChange={(e) => setNbPasswordInput(e.target.value)}
                      style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                      className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black shadow-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={nbSaving}
                    className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-bold rounded-xl shadow-md shadow-blue-500/20 transition-all"
                  >
                    {nbSaving ? '연결 확인 중...' : 'NewsBlur 계정 연결'}
                  </button>
                  {newsblurLoadError && <p className="text-sm text-red-600">{newsblurLoadError}</p>}
                </form>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
                  <span className="text-slate-700">NewsBlur 연결됨: {newsblurUsername}</span>
                  <button type="button" onClick={handleNewsblurDisconnect} className="text-xs text-red-600 hover:underline">
                    연결 해제
                  </button>
                </div>

                {newsblurLoadError && <p className="text-sm text-red-600">{newsblurLoadError}</p>}

                {!newsblurLoadError && newsblurFeeds.length === 0 && (
                  <p className="text-sm text-slate-500">구독 중인 피드가 없습니다.</p>
                )}

                {newsblurFeeds.length > 0 && (
                  <form onSubmit={handleRssSubmit} className="space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">구독 피드 선택</label>
                      <select aria-label="구독 피드 선택"
                        value={selectedFeedId}
                        onChange={(e) => setSelectedFeedId(e.target.value)}
                        style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                        className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black shadow-sm"
                      >
                        {newsblurFeeds.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={collecting || !selectedFeedId}
                      className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-bold rounded-xl shadow-md shadow-blue-500/20 transition-all"
                    >
                      {collecting ? '수집 중...' : '이 피드로 주제 생성'}
                    </button>
                  </form>
                )}
              </div>
            ))}

          {method === 'perplexity' && (
            <form onSubmit={handlePerplexitySubmit} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">시드 주제</label>
                <input
                  type="text"
                  required
                  value={perplexityTopic}
                  onChange={(e) => setPerplexityTopic(e.target.value)}
                  placeholder="예: 다이어트 보조제"
                  style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
                  className="w-full p-3 rounded-xl focus:outline-none focus:border-indigo-600 text-sm font-semibold text-black placeholder-slate-400 shadow-sm"
                />
              </div>
              <button
                type="submit"
                disabled={collecting}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-bold rounded-xl shadow-md shadow-blue-500/20 transition-all"
              >
                {collecting ? '검색 중...' : '현재 트렌딩 앵글로 주제 생성'}
              </button>
              {perplexityModeLabel && (
                <p className="text-[11px] text-slate-500">검색 방식: {perplexityModeLabel} · <a href="/admin/autokit/tistory/settings" onClick={saveDraftBeforeSettings} className="underline">설정에서 변경</a></p>
              )}
            </form>
          )}

          {method === 'shorts' && (
            <ShortsSearch
              key={userId}
              categoryId={collectCategoryId}
              savedSources={savedShortsSources}
              settingsHref={`${basePath}/settings`}
              onSaved={() => {
                if (!supabase) return
                const ticket = gateRef.current.ticket()
                if (ticket) void loadCandidates(supabase, ticket.owner, ticket)
              }}
            />
          )}

          {resultMsg && <p className="mt-3 text-sm font-semibold text-green-600">{resultMsg}</p>}
          {errorMsg && <p className="mt-3 text-sm font-semibold text-red-600">{errorMsg}</p>}
          {errorMsg && errorCode && SETTINGS_FIX_CODES.has(errorCode) && (
            <p className="mt-1 text-xs text-slate-600">
              입력한 주제와 카테고리는 그대로 남아 있습니다. <a href="/admin/autokit/tistory/settings" onClick={saveDraftBeforeSettings} className="font-semibold text-blue-600 underline">설정에서 Perplexity 확인하기</a> 뒤 다시 「수집」을 눌러 주세요.
            </p>
          )}
        </div>

        <h2 className="mb-3 text-lg font-bold text-slate-900">수집된 블로그 주제</h2>

        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-bold text-slate-500">카테고리 필터</label>
            <select aria-label="카테고리 필터"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
              className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-black"
            >
              <option value="all">전체</option>
              <option value="uncategorized">카테고리 없음</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
            <input
              type="checkbox"
              checked={filteredCandidates.length > 0 && filteredCandidates.every((c) => selectedIds.has(c.id))}
              onChange={() => {
                setSelectedIds((prev) => {
                  const allSelected = filteredCandidates.length > 0 && filteredCandidates.every((c) => prev.has(c.id))
                  const next = new Set(prev)
                  if (allSelected) {
                    filteredCandidates.forEach((c) => next.delete(c.id))
                  } else {
                    filteredCandidates.forEach((c) => next.add(c.id))
                  }
                  return next
                })
              }}
              className="h-4 w-4"
            />
            전체 선택
          </label>
          <span className="text-xs text-slate-500">{selectedIds.size}건 선택됨</span>

          <select aria-label="옮길 카테고리"
            value={moveCategoryId}
            onChange={(e) => setMoveCategoryId(e.target.value)}
            style={{ color: '#000000', backgroundColor: '#ffffff', border: '1.5px solid #cbd5e1' }}
            className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-black"
          >
            <option value="">카테고리 없음</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleMoveSelected}
            disabled={selectedIds.size === 0 || isMoving}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-900 disabled:opacity-50"
          >
            {isMoving ? '이동 중...' : '선택한 후보 이동'}
          </button>

          {moveMsg && (
            <span className={`text-xs font-semibold ${moveMsg.startsWith('이동 실패') ? 'text-red-600' : 'text-emerald-600'}`}>
              {moveMsg}
            </span>
          )}
        </div>
        {loading ? (
          <div className="py-20 text-center text-sm text-slate-400">불러오는 중...</div>
        ) : filteredCandidates.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            {candidates.length === 0
              ? '아직 수집된 블로그 주제가 없습니다. 위에서 방식을 선택해 첫 주제를 만들어보세요.'
              : '이 카테고리에 해당하는 후보가 없습니다.'}
          </div>
        ) : (
          <ul className="space-y-3">
            {filteredCandidates.map((c) => {
              const writeParams = new URLSearchParams({ topic: c.title, candidate: c.id }) // v1.87: 글감 출처를 이어 받도록 번호도 넘김
              if (c.keywords && c.keywords.length > 0) writeParams.set('keywords', c.keywords.join(','))
              return (
                <li key={c.id} className="bg-white border border-slate-200 rounded-2xl p-5">
                  <div className="mb-1 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(c.id)}
                        onChange={() => toggleSelect(c.id)}
                        className="mt-1 h-4 w-4 shrink-0"
                        aria-label="이동할 후보 선택"
                      />
                      <h3 className="text-sm font-bold text-slate-900">{c.title}</h3>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Link
                        href={`${basePath}/write/ai-form?${writeParams.toString()}`}
                        className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-blue-700"
                      >
                        이 주제로 글쓰기
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleDelete(c.id)}
                        disabled={deletingId === c.id}
                        className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {deletingId === c.id ? '삭제 중...' : '삭제'}
                      </button>
                    </div>
                  </div>
                  {c.category_id !== null && (
                    <div className="mb-2 ml-6">
                      <span className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-bold text-blue-700">
                        📁 {categoryNameById.get(c.category_id) ?? '카테고리 없음'}
                      </span>
                    </div>
                  )}
                  {c.summary && <p className="whitespace-pre-wrap text-sm text-slate-600">{c.summary}</p>}
                  {c.keywords && c.keywords.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {c.keywords.map((k) => (
                        <span key={k} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                          #{k}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="mt-2 text-xs text-slate-400">
                    {isShortsCandidate(c) ? (
                      <>
                        <span className="mr-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">▶ 유튜브 쇼츠</span>
                        <a href={c.source_input} target="_blank" rel="noopener noreferrer" className="underline">{c.source_input}</a>
                      </>
                    ) : (
                      <>{SOURCE_LABELS[c.source_type]} · {c.source_input}</>
                    )}{' '}
                    · {new Date(c.created_at).toLocaleString('ko-KR')}
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <CategoryManagementModal
        isOpen={showCategoryModal}
        onClose={() => setShowCategoryModal(false)}
        onCategoriesUpdated={() => {
          if (!supabase) return
          const ticket = gateRef.current.ticket()
          void loadCategories(supabase, ticket)
          if (ticket) void loadCandidates(supabase, ticket.owner, ticket)
        }}
      />
    </div>
  )
}
