import 'server-only'
import * as cheerio from 'cheerio'
import { BlockedUrlError, safeFetch } from '../safeFetch'
import { sanitizeYear } from '../yearPolicy'
import { openAIGenerationParams } from './openaiRequestParams'
import { PerplexityRequestError, perplexitySettingError, type PerplexityErrorContext } from './perplexityErrors'
import { validatePerplexityModel } from './perplexityModels'

const STRUCTURE_MODEL = 'gpt-6-luna'

// 다른 점: threads/shots는 후보 자체가 곧 게시글 본문이지만, blog는 후보가 "주제 + 키워드"
// 소재일 뿐이고 실제 장문 SEO 글 생성은 기존 /api/auto-post 파이프라인이 별도로 담당한다.
export interface BlogCandidateDraft {
  title: string
  summary: string
  keywords: string[]
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// v1.86 (BLC-12): 회원이 넣은 주소는 공용 기준 safe-fetch로만 가져온다 — 내부·사설 주소 차단, 리디렉트마다 재검사,
// 15초 제한, 본문은 3MB까지만 읽는다(넘으면 중단).
export const FETCH_TIMEOUT_MS = 15_000
export const FETCH_MAX_BYTES = 3 * 1024 * 1024

export async function readLimited(response: Response, maxBytes = FETCH_MAX_BYTES): Promise<ArrayBuffer> {
  const declared = Number(response.headers.get('content-length') ?? 0)
  if (declared > maxBytes) {
    await response.body?.cancel()
    throw new Error('페이지가 너무 큽니다(3MB 초과). 다른 주소를 넣어주세요.')
  }
  if (!response.body) return new ArrayBuffer(0)
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error('페이지가 너무 큽니다(3MB 초과). 다른 주소를 넣어주세요.')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength }
  return out.buffer
}

/** 응답 인코딩을 Content-Type 헤더(없으면 <meta charset>)로 감지해서 디코딩한다. */
async function fetchHtml(url: string): Promise<string> {
  let response: Response
  try {
    ;({ response } = await safeFetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Blog-Collector/1.0)' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }))
  } catch (error) {
    if (error instanceof BlockedUrlError) throw new Error(error.message)
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new Error(`페이지가 ${FETCH_TIMEOUT_MS / 1000}초 안에 응답하지 않았습니다. 잠시 뒤 다시 시도하거나 다른 주소를 넣어주세요.`)
    }
    throw new Error('페이지에 연결하지 못했습니다. 주소를 확인해주세요.')
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`페이지를 가져오지 못했습니다. (${response.status})`)
  }
  const buffer = await readLimited(response)
  const contentType = response.headers.get('content-type') ?? ''
  let charset = contentType.match(/charset=([^;]+)/i)?.[1]?.trim().toLowerCase()
  if (!charset) {
    const head = new TextDecoder('utf-8').decode(buffer.slice(0, 2000))
    charset = head.match(/<meta[^>]+charset=["']?([a-zA-Z0-9-]+)/i)?.[1]?.toLowerCase()
  }
  try {
    return new TextDecoder(charset || 'utf-8').decode(buffer)
  } catch {
    return new TextDecoder('utf-8').decode(buffer)
  }
}

/**
 * 네이버 뉴스처럼 카테고리 페이지가 JS로 렌더링돼서 정적 HTML에 게시글 링크가
 * 없는 경우, 서버가 직접 목록을 렌더링해주는 구버전 URL로 우회한다.
 * 해당하지 않는 사이트는 원래 URL을 그대로 반환한다.
 */
export function rewriteToScrapableListingUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    if (u.hostname === 'news.naver.com' || u.hostname === 'n.news.naver.com') {
      const m = u.pathname.match(/^\/(?:breakingnews\/)?section\/(\d+)(?:\/(\d+))?$/)
      if (m) {
        const legacy = new URL('https://news.naver.com/main/list.naver')
        legacy.searchParams.set('mode', 'LSD')
        legacy.searchParams.set('mid', 'sec')
        legacy.searchParams.set('sid1', m[1])
        if (m[2]) legacy.searchParams.set('sid2', m[2])
        return legacy.toString()
      }
    }
  } catch {
    // URL 파싱 실패 시 원본 그대로 진행
  }
  return rawUrl
}

// 뉴스/블로그 사이트에서 흔히 쓰이는 본문 컨테이너들. 순서대로 시도해서
// 내비게이션/광고 등 잡음 없이 실제 기사 본문만 뽑아낸다.
const MAIN_CONTENT_SELECTORS = [
  '#dic_area', // 네이버 뉴스
  '#articeBody',
  '#article_body',
  '[itemprop="articleBody"]',
  'article',
  '.article-body',
  '.article_body',
  '.post-content',
  '.entry-content',
]

/** HTTP 방식: 주어진 URL의 페이지 본문 텍스트를 추출한다. */
export async function fetchUrlText(url: string, maxChars = 8000): Promise<string> {
  const html = await fetchHtml(url)
  const $ = cheerio.load(html)
  $('script, style, nav, header, footer, aside').remove()

  let text = ''
  for (const selector of MAIN_CONTENT_SELECTORS) {
    const el = $(selector).first()
    if (el.length && el.text().trim().length > 100) {
      text = el.text()
      break
    }
  }
  if (!text) text = $('body').text()

  return text.replace(/\s+/g, ' ').trim().slice(0, maxChars)
}

export interface ArticleLink {
  url: string
  title: string
}

const NON_ARTICLE_EXT = /\.(css|js|jpe?g|png|gif|svg|ico|webp|woff2?|mp4|pdf|zip)(\?|$)/i

// 목록 페이지에 흔히 섞여 있는 필터/탭 링크(실제 게시글이 아님)를 걸러낸다.
const NON_ARTICLE_LINK_TEXT = /^(신문게재기사만|동영상기사|전체기사|더보기|이전|다음|맨위로)$/

// 뉴스 사이트는 목록 페이지(news.naver.com)와 기사 페이지(n.news.naver.com)의
// 서브도메인이 다른 경우가 흔해서, 서브도메인이 아니라 등록 도메인 단위로 비교한다.
function registrableDomain(hostname: string): string {
  return hostname.split('.').slice(-2).join('.')
}

/**
 * 카테고리/목록 페이지(예: 네이버 뉴스 섹션)의 HTML에서 개별 게시글로 보이는
 * 링크를 뽑아낸다. 기사 URL은 대체로 경로에 긴 숫자(기사 ID)를 포함한다는
 * 점을 휴리스틱으로 사용한다 — 완벽하진 않지만 뉴스/블로그형 목록 페이지에는 대체로 잘 맞는다.
 */
export function extractArticleLinks(html: string, pageUrl: string, maxLinks = 30): ArticleLink[] {
  let base: URL
  try {
    base = new URL(pageUrl)
  } catch {
    return []
  }

  const $ = cheerio.load(html)
  const seen = new Set<string>()
  const results: ArticleLink[] = []

  $('a[href]').each((_, el) => {
    if (results.length >= maxLinks) return
    const rawHref = $(el).attr('href')
    if (!rawHref || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:') || rawHref.startsWith('#')) {
      return
    }

    let absolute: string
    try {
      absolute = new URL(rawHref, pageUrl).toString()
    } catch {
      return
    }
    if (absolute === pageUrl || seen.has(absolute)) return

    let u: URL
    try {
      u = new URL(absolute)
    } catch {
      return
    }
    if (registrableDomain(u.hostname) !== registrableDomain(base.hostname)) return
    if (NON_ARTICLE_EXT.test(u.pathname)) return
    if (!/\d{5,}/.test(u.pathname)) return

    const linkText = $(el).text().replace(/\s+/g, ' ').trim()
    if (linkText.length < 4 || NON_ARTICLE_LINK_TEXT.test(linkText)) return

    seen.add(absolute)
    results.push({ url: absolute, title: linkText.slice(0, 200) })
  })

  return results
}

export function pickRandom<T>(items: T[], count: number): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr.slice(0, count)
}

/** 카테고리/목록 페이지의 HTML을 가져온다 (링크 추출용, 텍스트 추출과 별도). */
export async function fetchHtmlForLinks(url: string): Promise<string> {
  return fetchHtml(url)
}

export interface RssItemSummary {
  title: string
  link: string
  text: string
  isoDate?: string
}

export interface NewsblurFeedSummary {
  id: string
  title: string
  link: string
}

const NEWSBLUR_BASE = 'https://www.newsblur.com'

/** NewsBlur 방식: 아이디/비밀번호로 로그인해서 세션 쿠키를 발급받는다. */
export async function newsblurLogin(username: string, password: string): Promise<string> {
  const body = new URLSearchParams({ username, password })
  const response = await fetch(`${NEWSBLUR_BASE}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })

  const setCookie = response.headers.get('set-cookie')
  if (!response.ok || !setCookie) {
    throw new Error(`NewsBlur 로그인에 실패했습니다. (${response.status}) 아이디/비밀번호를 확인해주세요.`)
  }

  const sessionMatch = setCookie.match(/newsblur_sessionid=[^;]+/)
  if (!sessionMatch) {
    throw new Error('NewsBlur 로그인 응답에서 세션 쿠키를 찾지 못했습니다.')
  }
  return sessionMatch[0]
}

/** 로그인한 사용자가 NewsBlur에서 구독 중인 피드 목록을 가져온다. */
export async function fetchNewsblurFeeds(sessionCookie: string): Promise<NewsblurFeedSummary[]> {
  const response = await fetch(`${NEWSBLUR_BASE}/reader/feeds`, {
    headers: { Cookie: sessionCookie },
  })
  if (!response.ok) {
    throw new Error(`NewsBlur 구독 피드 목록을 가져오지 못했습니다. (${response.status})`)
  }
  const data = (await response.json()) as {
    feeds?: Record<string, { id?: number | string; feed_title?: string; feed_link?: string; feed_address?: string }>
  }

  return Object.values(data.feeds ?? {}).map((f) => ({
    id: String(f.id ?? ''),
    title: f.feed_title ?? '(제목 없음)',
    link: f.feed_link || f.feed_address || '',
  }))
}

/** 선택한 피드의 최근 글을 가져온다. */
export async function fetchNewsblurStories(
  sessionCookie: string,
  feedId: string,
  maxItems = 5,
): Promise<RssItemSummary[]> {
  const response = await fetch(`${NEWSBLUR_BASE}/reader/feed/${feedId}`, {
    headers: { Cookie: sessionCookie },
  })
  if (!response.ok) {
    throw new Error(`NewsBlur 피드 글 목록을 가져오지 못했습니다. (${response.status})`)
  }
  const data = (await response.json()) as {
    stories?: {
      story_title?: string
      story_permalink?: string
      story_content?: string
      story_date?: string
    }[]
  }

  return (data.stories ?? []).slice(0, maxItems).map((s) => ({
    title: s.story_title ?? '(제목 없음)',
    link: s.story_permalink ?? '',
    text: stripHtml(s.story_content ?? s.story_title ?? '').slice(0, 2000),
    isoDate: s.story_date,
  }))
}

const PERPLEXITY_SYSTEM_PROMPT = `당신은 최근 72시간 이내 한국어권에서 화제가 되고 있는 이슈를 찾는 리서처입니다.
주어진 주제와 관련해서 현재 가장 주목받고 있는 앵글(관점)을 최대 5개 찾아서, 각각에 대해
- 핵심 이슈 요약
- 출처(가능하면 URL)
- 왜 지금 화제인지
를 정리해서 알려주세요. 확인되지 않은 내용을 지어내지 마세요.`

/** 퍼플렉시티 방식: 주어진 시드 주제로 현재 트렌딩 앵글을 검색한다. */
/** 수집 방식(설정 화면에서 고르고 서버가 다시 검사한 값). 없으면 지금 Sonar. */
export type PerplexityCollectSetting = { mode: 'sonar' | 'search' } | { mode: 'search_model'; model: string }

const PERPLEXITY_API = 'https://api.perplexity.ai'

// 2026-11-28 Master msg_652b26acefe1 (BLOG-AUTO-AGENT-DEFAULT-CANDIDATE): 기본(sonar) 방식만 공식 Agent API로 옮긴다.
// 근거: https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/overview — 「Sonar Chat Completions support ended on September 27, 2026」,
// 동기 요청은 Agent API로 자동 변환 중. 공식 매핑 sonar-pro → effort "fast", system → instructions, user → input,
export const PERPLEXITY_AGENT_OUTPUT_CAP = 2000
/** 상한 등으로 끝까지 만들어지지 않은 답변(status "incomplete")은 정리·저장하지 않고 이 문구로 멈춘다(자동 재호출 없음). */
export const PERPLEXITY_TRUNCATED_MESSAGE =
  'Perplexity 답변이 길이 제한에 걸려 끝까지 만들어지지 않았습니다. 끊긴 답변은 글감으로 정리·저장하지 않았습니다. 주제를 더 좁혀 다시 시도해 주세요.'
/** 2026-11-30 (맥 독립 반례 msg_b586eb57a562): 명시적인 status "completed"가 아닌 답변(in_progress·알 수 없는 값·상태 없음)은 글이 있어도 정리·저장하지 않는다. */
export const PERPLEXITY_NOT_COMPLETED_MESSAGE =
  'Perplexity 답변이 완료 상태로 오지 않아 글감으로 정리·저장하지 않았습니다. 잠시 뒤 다시 시도해 주세요.'

type AgentOutputItem = {
  type?: unknown
  content?: { type?: unknown; text?: unknown; annotations?: { url?: unknown }[] }[]
  results?: { id?: unknown; url?: unknown }[]
}
type AgentResponse = { status?: unknown; output?: AgentOutputItem[] }
/** 출처로 쓸 수 있는 주소만: URL 파서가 읽고, http/https이며, 호스트가 있어야 한다(「https://?」 같은 값은 버림). */
const toWebUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const raw = value.trim()
  if (!/^https?:\/\//i.test(raw)) return null
  try {
    const u = new URL(raw)
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? raw : null
  } catch {
    return null
  }
}
/** 제공자가 붙인 출처 번호(양의 정수)만 인정한다. 그 밖의 값은 번호 없음으로 본다. */
const toCitationId = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

/**
 * Agent API 응답 → 정리용 원문(답변 글 + 출처 주소 목록 최대 10개).
 * 예전 Sonar 답변은 본문에 출처가 섞여 있었으므로, 출처(search_results, 없으면 annotations)를 글 끝 「출처:」로 붙여 정리 AI가 계속 볼 수 있게 한다.
 * 실패·끊김·빈 답변은 오류(정리·저장 전 중단).
 */
export function readAgentReportText(data: AgentResponse | null | undefined): string {
  if (data?.status === 'failed') throw new Error('Perplexity가 답변을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.')
  if (data?.status === 'incomplete') throw new Error(PERPLEXITY_TRUNCATED_MESSAGE)
  const items = Array.isArray(data?.output) ? data!.output! : []
  const texts: string[] = []
  const annotationUrls: string[] = []
  const results: { id: number | null; url: string }[] = []
  for (const item of items) {
    if (item?.type === 'message' && Array.isArray(item.content)) {
      for (const part of item.content) {
        if (part?.type === 'output_text' && typeof part.text === 'string') texts.push(part.text)
        for (const a of Array.isArray(part?.annotations) ? part.annotations : []) {
          const url = toWebUrl(a?.url)
          if (url) annotationUrls.push(url)
        }
      }
    } else if (item?.type === 'search_results' && Array.isArray(item.results)) {
      for (const r of item.results) {
        const url = toWebUrl(r?.url)
        if (url) results.push({ id: toCitationId(r?.id), url })
      }
    }
  }
  const content = texts.join('\n').trim()
  if (!content) throw new Error('Perplexity가 빈 응답을 반환했습니다.')
  // 글이 있어도 완료가 명시된 답변만 통과(진행 중·알 수 없는 상태·상태 없음은 부분 답변일 수 있음, 자동 재호출 없음).
  if (data?.status !== 'completed') throw new Error(PERPLEXITY_NOT_COMPLETED_MESSAGE)
  // 같은 주소는 처음 것만, 최대 10개. annotations에는 번호가 없다.
  const seen = new Set<string>()
  const kept = (results.length ? results : annotationUrls.map((url) => ({ id: null as number | null, url })))
    .filter((s) => (seen.has(s.url) ? false : (seen.add(s.url), true)))
    .slice(0, 10)
  // 답변의 [n] 표시는 search_results의 id n과 짝이다(공식 how-to). 남긴 출처의 명시 번호를 먼저 확보해 바꾸지 않고,
  // 번호가 없거나 앞 항목과 겹치는 번호에는 아직 안 쓴 가장 작은 번호를 준다(서로 다른 주소가 같은 번호를 갖지 않게).
  const used = new Set<number>()
  const explicit = kept.map((s) => (s.id !== null && !used.has(s.id) ? (used.add(s.id), s.id) : null))
  let next = 1
  const sources = kept.map((s, i) => {
    let label = explicit[i]
    if (label === null) {
      while (used.has(next)) next++
      label = next
      used.add(label)
    }
    return { label, url: s.url }
  })
  return sources.length ? `${content}\n\n출처:\n${sources.map((s) => `[${s.label}] ${s.url}`).join('\n')}` : content
}

/** 한 번만 보낸다(자동 재시도 없음). 실패는 원문 없이 분류해 던지고 로그에는 상태·분류만 남긴다. */
async function perplexityPost(path: string, apiKey: string, body: unknown, context: PerplexityErrorContext): Promise<unknown> {
  const response = await fetch(`${PERPLEXITY_API}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const errorBody = await response.text().catch(() => '')
    const failure = new PerplexityRequestError(response.status, errorBody, context)
    console.warn('[perplexity] 글감 검색 실패', path, response.status, failure.code)
    throw failure
  }
  return response.json()
}

type SearchResult = { title?: unknown; url?: unknown; snippet?: unknown; date?: unknown }

/** Search API 결과를 정리용 원문으로(제목·날짜·주소·요약). 결과가 없으면 다음 단계(모델·정리)로 넘어가지 않는다. */
async function searchSources(topic: string, apiKey: string): Promise<string> {
  const data = (await perplexityPost('/search', apiKey, { query: topic, max_results: 10, search_recency_filter: 'week' }, 'sonar')) as { results?: SearchResult[] }
  const results = Array.isArray(data?.results) ? data.results : []
  const lines = results
    .filter((r) => typeof r?.title === 'string' && typeof r?.url === 'string')
    .map((r, i) => {
      const date = typeof r.date === 'string' && r.date ? ` (${r.date})` : ''
      const snippet = typeof r.snippet === 'string' ? r.snippet.slice(0, 600) : ''
      return `[${i + 1}] ${r.title}${date}\n주소: ${r.url}\n요약: ${snippet}`
    })
  if (!lines.length) throw new Error('Perplexity 검색 결과가 없습니다. 주제를 바꿔 다시 시도해 주세요.')
  return `주제: ${topic}\n\n최근 검색 자료:\n${lines.join('\n\n')}`
}

export async function searchPerplexityTrending(topic: string, apiKey: string, setting?: PerplexityCollectSetting): Promise<string> {
  if (!apiKey) {
    throw new Error('Perplexity API 키가 없습니다. 설정 > API 키 설정에서 관리자 공용 Perplexity API 키를 등록해주세요.')
  }

  // 2026-11-26 Master msg_af77ea257874: 선택 모델은 어떤 요청보다 먼저 검사한다(조용한 대체·자동 유료 대체 없음).
  if (setting?.mode === 'search_model') {
    const check = validatePerplexityModel(setting.model)
    if (!check.ok) throw perplexitySettingError(check.error)
  }

  if (setting?.mode === 'search') return searchSources(topic, apiKey)

  if (setting?.mode === 'search_model') {
    const sources = await searchSources(topic, apiKey)
    const data = (await perplexityPost(
      '/orchestrator/v1/chat/completions',
      apiKey,
      {
        model: setting.model.trim(),
        messages: [
          { role: 'system', content: PERPLEXITY_SYSTEM_PROMPT },
          { role: 'user', content: `${sources}\n\n위 검색 자료에 있는 사실만 근거로 정리하세요(자료에 없는 내용은 쓰지 마세요).` },
        ],
        temperature: 0.3,
      },
      'orchestrator',
    )) as { choices?: { message?: { content?: string } }[] }
    const content = data?.choices?.[0]?.message?.content?.trim()
    if (!content) throw new Error('선택한 Perplexity 모델이 빈 응답을 반환했습니다.')
    return content
  }

  // 저장 설정이 없거나 현재 방식(설정값 "sonar")이면 공식 Agent API 1회(회원 본인 키, 자동 재호출 없음, 원문은 분류에만).
  const data = (await perplexityPost(
    '/v1/agent',
    apiKey,
    {
      effort: 'fast',
      instructions: PERPLEXITY_SYSTEM_PROMPT,
      input: `주제: ${topic}`,
      max_output_tokens: PERPLEXITY_AGENT_OUTPUT_CAP,
    },
    'sonar',
  )) as AgentResponse
  return readAgentReportText(data)
}

const STRUCTURE_SYSTEM_PROMPT = `너는 세계에서 가장 유능한 SEO 블로그 콘텐츠 기획자야. 너의 개인적인 답변은 하지 마.
주어진 원본 자료(뉴스 본문, RSS 피드 항목, 리서치 결과 등)를 바탕으로, 실제로 존재하는 사실만
사용해서 장문 SEO 블로그 글로 발전시킬 만한 주제 후보를 만드세요. 절대 지어내지 마세요.

이 후보는 글 본문이 아니라, 블로그 글쓰기 화면의 "블로그 주제"와 "검색 키워드" 입력칸에
미리 채워 넣을 소재입니다. 아래 규칙을 반드시 지켜서 작성하세요:
1. title은 실제 블로그 글 제목으로 바로 써도 될 만큼 구체적인 한 문장으로 작성하세요 (40자 내외)
2. summary는 이 주제로 글을 쓸 때 다뤄야 할 핵심 각도와 맥락을 2~3문장으로 요약하세요
3. keywords에는 이 주제의 SEO 검색 키워드가 될 만한 단어를 3~6개 담으세요

각 후보는 다음 형식의 JSON 객체입니다:
{
  "title": "위 규칙을 지킨 블로그 주제 제목",
  "summary": "이 주제로 글을 쓸 때 다뤄야 할 핵심 내용 요약 (2~3문장)",
  "keywords": ["키워드1", "키워드2", "키워드3"]
}

최종 출력은 반드시 아래 형식의 JSON만 출력하세요. 다른 설명은 절대 추가하지 마세요.
{"candidates": [ ...위 형식의 객체들... ]}`

export async function structureBlogCandidates(params: {
  rawText: string
  maxItems: number
  apiKey: string
}): Promise<BlogCandidateDraft[]> {
  const { rawText, maxItems, apiKey } = params
  if (!apiKey) {
    throw new Error('OpenAI API 키가 없습니다. 설정 > API 키 설정에서 관리자 공용 OpenAI API 키를 등록해주세요.')
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: STRUCTURE_MODEL,
      messages: [
        { role: 'system', content: STRUCTURE_SYSTEM_PROMPT },
        {
          role: 'user',
          content: `아래 원본 자료로 블로그 주제 후보를 최대 ${maxItems}개 만들어주세요.\n\n${rawText}`,
        },
      ],
      response_format: { type: 'json_object' },
      ...openAIGenerationParams(STRUCTURE_MODEL, { temperature: 0.6 }),
    }),
  })

  if (!response.ok) {
    const errorBody = await response.text()
    throw new Error(`AI 구조화 요청이 실패했습니다. (${response.status}) ${errorBody}`)
  }

  const data = (await response.json()) as { choices?: { message?: { content?: string } }[] }
  const raw = data.choices?.[0]?.message?.content?.trim()
  if (!raw) {
    throw new Error('AI가 빈 응답을 반환했습니다.')
  }

  let parsed: { candidates?: BlogCandidateDraft[] }
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('AI 응답을 JSON으로 해석하지 못했습니다.')
  }

  const candidates = (parsed.candidates ?? []).filter((c) => c?.title)
  if (candidates.length === 0) {
    throw new Error('생성된 블로그 주제 후보가 없습니다.')
  }
  // v1.86 (BLC-12): 주제·키워드의 과거 연도는 올해로(공용 year-policy)
  return candidates.slice(0, maxItems).map((c) => ({ ...c, title: sanitizeYear(c.title), keywords: (c.keywords ?? []).map((k) => sanitizeYear(k)) }))
}
