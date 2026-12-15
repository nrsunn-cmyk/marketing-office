import { CollectedNewsResult } from './collector'
import { mdLiteToHtml, estimateReadingMinutes, extractExcerpt, formatReadableParagraphs } from '@/features/autokit/tistory/utils/markdown'
import { generateSegmentImages } from './imageGenerator'
import { generateContentJson } from '@/features/autokit/tistory/utils/ai/contentJson'
import { DEFAULT_CONTENT_PROVIDER, DEFAULT_IMAGE_COUNT, resolveContentModel, resolveImageCount, type ContentProvider } from '@/features/autokit/tistory/utils/ai/contentModels'
import { removeDuplicateTitleLines } from '@/features/autokit/tistory/utils/duplicateTitle'
import { sanitizeBodyYear, sanitizeYear } from '@/features/autokit/tistory/utils/yearPolicy'
import { sourceMaterialRule, type SourceMaterial } from '@/features/autokit/tistory/utils/postSource'
import { dropRepeatedHeading, plainHeading } from './headingDedupe'
import { lengthPlan } from './lengthPlan'
import { narrativeStructureRule } from './narrativeStructure'
import { readSourcesRule, type ReadSource } from './sourceUrl'

function koreaNowRule(now: Date = new Date()): string {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit" }).format(now).split("-");
  return `[기준 시점: 한국 시간으로 지금은 ${y}년 ${Number(m)}월입니다. 계절·시기 표현(봄·여름·가을·겨울, 명절, 연말연시 등)은 현재 월에 맞추고, 근거 없이 다른 계절을 쓰지 마세요.]`;
}

/** 이미지 생성에 실패한 칸은 빈 이미지 태그를 남기지 않는다. */
function imageLine(alt: string, url: string): string {
  return url ? `![${alt}](${url})` : ''
}

// 모델이 강조 목적으로 문구 양끝을 따옴표로 감싸면 티스토리에도 그대로 보인다.
// 문장부호로 둘러싸인 인라인 구절만 정리해 URL·Markdown 구조와 영어 축약형은 보존한다.
function removeDecorativeQuotes(value: string): string {
  return String(value || '')
    .replace(/[“‘]([^“”‘’\n]{1,240})[”’]/g, '$1')
    .replace(/(^|[\s([{])['"]([^'"\n]{1,240})['"](?=$|[\s)\]}.!,?])/gm, '$1$2')
}

// 이미 저장된 글의 섹션은 utils/stripImageSchema.ts의 removeImagePromptSection()이 화면·편집기에서 걷어낸다.

export interface AutoPostOptions {
  topic: string
  categorySlug?: string
  tone?: string
  targetAudience?: string
  wordCount?: number
  keywords?: string[]
  referenceUrls?: string[]
  sourceMaterial?: SourceMaterial // 2026-10-23: 글감 출처를 본문 근거로
  customInstructions?: string
  /** 2026-11-22 BLK-F2: 글을 풀어 가는 순서(utils/news/narrativeStructure.ts). 없거나 「기본」이면 지시문 변화 없음 */
  narrativeStructure?: string
  /** 2026-11-22 BLK-F4: 서버가 읽어 온 자료(유튜브 영상 정리·붙여 넣은 원문). 없으면 지시문 변화 없음 */
  readSources?: ReadSource[]
  /** 본문 생성 플랫폼·모델·본인 키 (SEO 스튜디오와 같은 선택지, utils/ai/contentModels.ts) */
  contentProvider?: ContentProvider
  contentModel?: string
  contentApiKey?: string
  /** 이미지 생성용 본인 Gemini 키 */
  nanoBananaApiKey?: string
  imageModel?: string
  /** 글에 넣을 이미지 장수(1~5, 기본 3) */
  imageCount?: number
  /** 이미지를 저장할 회원 id(Supabase Storage post-images/<id>/tistory-auto-blog/) */
  storageUserId: string
  cta?: {
    text: string
    url: string
  }
}

export interface GeneratedPostResult {
  title: string
  excerpt: string
  contentMarkdown: string
  contentHtml: string
  readingMinutes: number
  categorySlug: string
  topKeywords: string[]
}

function generateHashtags(topic: string, keywords: string[], parsedJson?: Record<string, string>): string {
  const candidateSet = new Set<string>()

  const topicWords = topic.replace(/[^\w\s가-힣]/g, ' ').split(/\s+/).filter((w) => w.length >= 2)
  topicWords.forEach((w) => candidateSet.add(w))

  if (keywords && keywords.length > 0) {
    keywords.forEach((k) => {
      const clean = k.replace(/[^\w가-힣]/g, '').trim()
      if (clean.length >= 2) candidateSet.add(clean)
    })
  }

  if (parsedJson) {
    ;['소제목 1', '소제목 2', '소제목 3', '소제목 4'].forEach((key) => {
      if (parsedJson[key]) {
        const words = parsedJson[key]
          .replace(/[^\w\s가-힣]/g, ' ')
          .split(/\s+/)
          .filter((w: string) => w.length >= 2 && !/^(완벽|가이드|분석|전망|소개|관련|핵심|장점|활용|파급|효과)$/.test(w))
        words.forEach((w: string) => candidateSet.add(w))
      }
    })
  }

  const defaultExts = ['시장전망', '기술혁신', '트렌드분석', '핵심요약', '비즈니스전략', '정책분석', '경제전망']
  defaultExts.forEach((e) => candidateSet.add(e))

  const tags = Array.from(candidateSet)
    .slice(0, 10)
    .map((t) => `#${t}`)
  return tags.join(' ')
}

// AI 응답 형식 검사(2026-11-20, Master msg_00f267650a0d): 필수 칸이 빠졌거나 글자가 아니면 기본 문구로 채워
// 저장하지 않고 거절한다. 문단은 예전 별칭(「1문단」)도 받는다. 이미지 생성 전에 검사해 이미지 비용도 쓰지 않는다.
const REQUIRED_POST_FIELDS: readonly (readonly string[])[] = [
  ['제목'], ['요약글'],
  ['소제목 1'], ['소제목 2'], ['소제목 3'], ['소제목 4'],
  ['문단 1', '1문단'], ['문단 2', '2문단'], ['문단 3', '3문단'], ['문단 4', '4문단'],
]

export type PostJsonCheck =
  | { ok: true; data: Record<string, string> }
  | { ok: false; problems: string[] }

export function validatePostJson(value: unknown): PostJsonCheck {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, problems: ['응답 전체(JSON 객체 아님)'] }
  const source = value as Record<string, unknown>
  const data: Record<string, string> = {}
  const problems: string[] = []
  for (const keys of REQUIRED_POST_FIELDS) {
    const present = keys.map((key) => source[key]).filter((item) => item !== undefined && item !== null)
    const text = present.find((item): item is string => typeof item === 'string' && item.trim() !== '')
    if (text !== undefined) data[keys[0]] = text
    else problems.push(`${keys[0]}(${present.some((item) => typeof item !== 'string') ? '글자 아님' : '비어 있음'})`)
  }
  return problems.length ? { ok: false, problems } : { ok: true, data }
}

async function generateWithContentModel(
  newsData: CollectedNewsResult,
  options: AutoPostOptions,
  apiKey: string
): Promise<{ title: string; excerpt: string; contentMarkdown: string }> {
  const keywordsList = options.keywords && options.keywords.length > 0
    ? options.keywords.slice(0, 5)
    : newsData.topKeywords.slice(0, 5)

  const mainKeyword = keywordsList[0] || options.topic
  const subKey1 = keywordsList[1] || `${options.topic} 트렌드`
  const subKey2 = keywordsList[2] || `${options.topic} 핵심 장점`
  const subKey3 = keywordsList[3] || `${options.topic} 실전 활용`
  const subKey4 = keywordsList[4] || `${options.topic} 파급 효과`

  const toneRule = options.tone ? `- 글 분위기 (Tone): '${options.tone}' 어조와 문체로 작성하세요.` : ''
  const audienceRule = options.targetAudience ? `- 대상 독자 (Target Audience): '${options.targetAudience}' 독자층을 염두에 두고 맞춤형 용어와 어조로 작성하세요.` : ''
  // 2026-10-23 v1.92 후보: 분량을 단락 「개수」로 지시한다(글자 수만 주면 GPT-4.1도 목표의 60%만 씀, 글 20번) — utils/news/lengthPlan.ts
  const { totalChars, perSection: minPerParagraph, unitsPerSection } = lengthPlan(options.wordCount)
  const wordCountRule = options.wordCount ? `- 목표 분량: 공백 제외 약 ${totalChars}자(문단 4개 × 약 ${minPerParagraph}자)로 풍부하게 작성하세요.` : ''
  const referenceRule = options.referenceUrls && options.referenceUrls.length > 0 ? `- 참고 URL: ${options.referenceUrls.join(', ')}` : ''
  const structureRule = narrativeStructureRule(options.narrativeStructure)
  const readRule = readSourcesRule(options.readSources)
  const customRule = options.customInstructions ? `- 추가 필수 지시사항 (Custom Instructions): ${options.customInstructions} (★ 이 지침을 최우선으로 반영할 것)` : ''

  const prompt = `
당신은 대한민국 최고의 SEO 블로그 전문 에디터입니다.
구글과 네이버 검색엔진이 선호하는 고품질 SEO 맞춤 포스트를 지정된 JSON 형식으로 생성해 주세요.

[주제 및 키워드 정보]:
- 주제: ${options.topic}
- 메인 키워드: ${mainKeyword}
- 서브 키워드1: ${subKey1}
- 서브 키워드2: ${subKey2}
- 서브 키워드3: ${subKey3}

[24시간 실시간 뉴스 컨텍스트]:
${newsData.summaryPromptContext}

[사용자 세부 맞춤 옵션 지침]:
${toneRule}
${audienceRule}${structureRule ? `\n${structureRule}` : ''}
${wordCountRule}
${referenceRule}
${sourceMaterialRule(options.sourceMaterial)}${readRule ? `\n${readRule}` : ''}
${customRule}

[기준 연도 엄수: 현재 연도는 ${new Date().getFullYear()}년입니다. 모든 연도 표기, 정책, 정보, 가이드, 제목은 반드시 ${new Date().getFullYear()}년(당해 연도)을 기준으로 작성하세요. 과거 연도(2023년, 2024년 등)로 퇴행하지 마세요. 단, 실제로 있었던 과거 사실의 연도는 그대로 둡니다.]
${koreaNowRule()}

[★ 글쓰기 필수 요구 규칙]:
1. 제목: 매력적이고 SEO에 적합하며 관련 키워드가 자연스럽게 조합된 제목으로 작성하세요. 제목은 JSON의 "제목" 값에만 넣습니다. "요약글", 모든 "소제목", 모든 "문단"에 같은 제목을 #/##/HTML/일반 텍스트 어떤 형태로도 다시 쓰지 마세요. 본문은 요약 문장 또는 제목과 다른 소제목으로 시작하세요.
2. 소제목 및 문단 구성: { "제목", "요약글", "소제목 1", "소제목 2", "소제목 3", "소제목 4", "문단 1", "문단 2", "문단 3", "문단 4" } 4개의 독립적인 소제목과 문단으로 구성하세요. 4개 문단은 서로 다른 핵심 내용을 다루세요.
3. 태그 사용 필수 룰:
   - 각 문단의 소제목("소제목 1", "소제목 2", "소제목 3", "소제목 4")은 마크다운 ## (<h2>) 태그로 표현됩니다. 프로그램이 ##를 직접 붙이므로 "소제목" 값에는 #·## 기호 없이 소제목 글자만 넣으세요.
   - 각 문단("문단 1"~"문단 4")은 마크다운 ### (<h3>) 작은 제목 1개로 시작하세요(글 전체 4개). ### 작은 제목은 바로 위 ## 소제목과 다른 문구로 쓰고, 소제목 문구를 그대로 되풀이하지 마세요.
   - 글 전체 내용 중 리스트 또는 핵심 질문/답변 목록 부분에 마크다운 - (<li>) 태그를 2번 이상 사용하세요.
4. 분량 및 딥다이브 설명 (단락 개수를 반드시 지키세요):
   - 각 문단은 「### 작은 제목 1개 + 단락 ${unitsPerSection}개」로 구성합니다. 단락 하나는 3~4문장입니다. 목록(-)은 단락 수에 넣지 않습니다.
   - 단락마다 구체적인 예시, 수치, 실천 방법 중 하나 이상을 담으세요. 같은 말을 되풀이해 길이를 채우지 마세요.
   - 그래서 문단마다 공백 제외 약 ${minPerParagraph}자 이상, 글 전체 약 ${totalChars}자 이상이 됩니다. 단락 수를 줄이거나 짧게 요약하지 마세요.
5. 가독성 및 톤앤매너:
   - 정보성 글을 작성하되, 사람들이 끝까지 읽기 편하도록 대학생 수준에서 편하게 읽을 수 있는 명확하고 친절한 어조로 작성하세요.
   - 구글 검색 사용자의 검색 의도를 고려하여 질의-답변(Q&A) 구조와 명쾌한 해결책을 제시하세요.
   - 단락(3~4문장)마다 줄바꿈(\n\n)을 넣어 가독성을 극대화하세요.
   - 강조하려고 일반 단어·표현을 작은따옴표/큰따옴표로 감싸지 마세요. 직접 인용이나 고유 명칭에 꼭 필요한 따옴표만 원문 표기 그대로 사용하세요.

[필수 지침 - JSON 출력 구조]:
아래 10개 키를 포함하는 순수한 JSON 형식으로 출력하세요 (추가 설명/마크다운 백틱 없이 순수 JSON만 출력):
{
  "제목": "매력적이고 SEO에 최적화된 포스트 제목",
  "요약글": "핵심 내용을 요약한 2~3문장 서술",
  "소제목 1": "${subKey1} 관련 매력적인 1번 소제목",
  "소제목 2": "${subKey2} 관련 매력적인 2번 소제목",
  "소제목 3": "${subKey3} 관련 매력적인 3번 소제목",
  "소제목 4": "${subKey4} 관련 매력적인 4번 소제목",
  "문단 1": "소제목 1에 해당하는 ### 작은 제목 1개 + 단락 ${unitsPerSection}개(단락마다 3~4문장, 예시·수치·방법 포함, LI 태그 활용, 단락 사이 \n\n 줄바꿈)",
  "문단 2": "소제목 2에 해당하는 ### 작은 제목 1개 + 단락 ${unitsPerSection}개(단락마다 3~4문장, 예시·수치·방법 포함, LI 태그 활용, 단락 사이 \n\n 줄바꿈)",
  "문단 3": "소제목 3에 해당하는 ### 작은 제목 1개 + 단락 ${unitsPerSection}개(단락마다 3~4문장, 예시·수치·방법 포함, LI 태그 활용, 단락 사이 \n\n 줄바꿈)",
  "문단 4": "소제목 4에 해당하는 ### 작은 제목 1개 + 단락 ${unitsPerSection}개(단락마다 3~4문장, 예시·수치·방법 포함, LI 태그 활용, 단락 사이 \n\n 줄바꿈)"
}
`.trim()

  // 회원이 고른 본문 생성 플랫폼·모델로 호출한다(SEO 스튜디오와 같은 어댑터). 실패하면 예전처럼 틀에 박힌 기본 글로
  // 조용히 대체하지 않고 오류를 그대로 올려 화면에 알린다(2026-10-01).
  const provider = options.contentProvider ?? DEFAULT_CONTENT_PROVIDER
  const model = resolveContentModel(provider, options.contentModel)
  console.log(`[AI Post Generator] content model: ${provider} / ${model}`)
  const check = validatePostJson(await generateContentJson({
    provider,
    apiKey,
    model,
    system: '당신은 대한민국 최고의 SEO 블로그 전문 에디터입니다. 요청한 JSON 형식만 출력합니다.',
    user: prompt,
  }))
  if (!check.ok) {
    throw new Error(`AI 응답 형식이 올바르지 않아 글을 저장하지 않았습니다(빠지거나 잘못된 칸: ${check.problems.join(', ')}). 다시 생성해 주세요.`)
  }
  const parsed = check.data

  // v1.86 (BLC-12): 공용 year-policy — 제목·태그의 과거 연도는 올해로, 요약·본문은 최신 정보 표기만 올해로(과거 사실은 보존)
  const title = sanitizeYear(parsed['제목'])
  const excerpt = sanitizeBodyYear(parsed['요약글'])

  const body1Text = sanitizeBodyYear(formatReadableParagraphs(parsed['문단 1']))
  const body2Text = sanitizeBodyYear(formatReadableParagraphs(parsed['문단 2']))
  const body3Text = sanitizeBodyYear(formatReadableParagraphs(parsed['문단 3']))
  const body4Text = sanitizeBodyYear(formatReadableParagraphs(parsed['문단 4']))

  const hashtags = sanitizeYear(generateHashtags(options.topic, keywordsList, parsed))

  // 나머지(문단 이미지 k장)는 문단 4개를 k개 묶음으로 나눠 **글 전체에 고르게** 맡긴다 — 앞 문단에만 몰리지 않게.
  //   k=1 → [문단1~4]  k=2 → [1~2][3~4]  k=3 → [1~2][3][4]  k=4 → [1][2][3][4]
  // 각 이미지는 자기 묶음 안에서만 핵심 문장을 골라 그리고(이미지끼리 내용이 겹치지 않음), 묶음 첫 문단의 소제목 바로 아래에 넣는다.
  const imageCount = resolveImageCount(options.imageCount ?? DEFAULT_IMAGE_COUNT)
  const sectionBodies = [body1Text, body2Text, body3Text, body4Text]
  // AI가 소제목 값에 「## 」를 붙여도 renderSection이 한 번만 붙이도록 기호를 먼저 지운다(2026-11-16 B-4 P2)
  const headings = [parsed['소제목 1'], parsed['소제목 2'], parsed['소제목 3'], parsed['소제목 4']].map(
    (value, index) => plainHeading(value) || [subKey1, subKey2, subKey3, subKey4][index],
  )
  const paragraphGroups = groupParagraphs(sectionBodies.length, imageCount - 1)
  // 제목용 구간: 요약 + 각 문단 앞부분(전체 내용을 대표하는 문장을 고르게)
  const overviewSegment = [excerpt, ...sectionBodies.map((text) => text.slice(0, 900))].filter(Boolean).join('\n\n')
  const segments = [overviewSegment, ...paragraphGroups.map((group) => group.map((index) => sectionBodies[index]).join('\n\n'))]
  const segmentLabels = [
    'Whole article overview — choose the sentence that best represents the entire post',
    ...paragraphGroups.map((group) => `Paragraph ${group.map((index) => index + 1).join('-')}: ${group.map((index) => headings[index]).join(' / ')}`),
  ]
  console.log(`[AI Post Generator] ${imageCount} images → title 1 + paragraph groups ${JSON.stringify(paragraphGroups.map((g) => g.map((i) => i + 1)))}`)
  // 2026-10-23: 0장이면 이미지 생성을 건너뛴다(이미지 비용 없음)
  const images = imageCount === 0 ? [] : await generateSegmentImages({
    topic: options.topic,
    title,
    segments,
    segmentLabels,
    apiKey: options.nanoBananaApiKey,
    model: options.imageModel,
    storageUserId: options.storageUserId,
  })
  const titleImageLine = imageLine(`${title} 대표 비주얼`, images[0]?.url || '')
  // 문단 번호 → 그 문단 소제목 아래에 넣을 이미지(묶음 첫 문단에만)
  const imageBySection = new Map(paragraphGroups.map((group, groupIndex) => [group[0], images[groupIndex + 1]?.url || '']))
  const renderSection = (index: number) => {
    const line = imageBySection.has(index) ? imageLine(`${headings[index]} 비주얼`, imageBySection.get(index) || '') : ''
    return [`## ${headings[index]}`, line, dropRepeatedHeading(sectionBodies[index], headings[index])].filter(Boolean).join('\n\n')
  }

  const contentMarkdown = removeDecorativeQuotes(`
> ${excerpt}

${titleImageLine}

${renderSection(0)}

${renderSection(1)}

${renderSection(2)}

${renderSection(3)}

${
  options.cta?.text && options.cta?.url
    ? `
---

> [👉 ${options.cta.text} 바로가기](${options.cta.url})
`
    : ''
}

---

${hashtags}
`.trim())

  return { title, excerpt, contentMarkdown }
}

export async function generateAutoPost(
  newsData: CollectedNewsResult,
  options: AutoPostOptions
): Promise<GeneratedPostResult> {
  // 본문은 회원이 고른 플랫폼의 본인 키(contentApiKey), 이미지는 본인 Gemini 키(nanoBananaApiKey)로만 만든다.
  // 키 확인은 app/api/auto-post/route.ts가 먼저 한다. 예전엔 생성이 실패하면 AI 없이 틀에 박힌 "24h 심층 분석" 기본 글을
  // 대신 저장했는데, 실제 생성 결과처럼 보여 오해를 낳아 없앴다 — 실패하면 오류를 화면에 알린다(2026-10-01).
  if (!options.contentApiKey) throw new Error('본문 생성용 API 키가 없습니다. 설정 페이지에서 관리자 공용 키를 등록해주세요.')
  const postData = await generateWithContentModel(newsData, options, options.contentApiKey)

  const contentMarkdown = removeDuplicateTitleLines(postData.contentMarkdown, postData.title)
  const contentHtml = mdLiteToHtml(contentMarkdown)
  const readingMinutes = estimateReadingMinutes(contentMarkdown)
  const categorySlug = options.categorySlug || inferCategorySlug(options.topic, newsData.topKeywords)

  return {
    title: postData.title,
    excerpt: postData.excerpt,
    contentMarkdown,
    contentHtml,
    readingMinutes,
    categorySlug,
    topKeywords: newsData.topKeywords,
  }
}

export const generateSeoPost = generateAutoPost;

function inferCategorySlug(topic: string, keywords: string[]): string {
  const topicLower = (topic + ' ' + keywords.join(' ')).toLowerCase()

  if (/react|next\.js|frontend|프론트/i.test(topicLower)) return 'react'
  if (/rust|wasm/i.test(topicLower)) return 'rust'
  if (/devops|ci\/cd|pipeline|인프라/i.test(topicLower)) return 'devops'
  if (/k8s|kubernetes|쿠버네티스/i.test(topicLower)) return 'kubernetes'
  if (/typescript|타입스크립트/i.test(topicLower)) return 'typescript'
  if (/javascript|자바스크립트/i.test(topicLower)) return 'javascript'
  if (/go|golang/i.test(topicLower)) return 'go'
  if (/docker|도커/i.test(topicLower)) return 'docker'
  if (/database|db|sql|postgresql|supabase/i.test(topicLower)) return 'database'
  if (/security|보안|인증|auth/i.test(topicLower)) return 'security'
  if (/performance|성능|최적화/i.test(topicLower)) return 'performance'

  return 'architecture'
}

/** 문단 n개를 k개의 연속된 묶음으로 고르게 나눈다(앞 묶음이 더 큼). 예: n=4 → k=1 [[0,1,2,3]], k=2 [[0,1],[2,3]], k=3 [[0,1],[2],[3]], k=4 [[0],[1],[2],[3]]. */
function groupParagraphs(n: number, k: number): number[][] {
  if (k <= 0) return []
  const count = Math.min(k, n)
  const groups: number[][] = []
  let start = 0
  for (let i = 0; i < count; i += 1) {
    const size = Math.floor(n / count) + (i < n % count ? 1 : 0)
    groups.push(Array.from({ length: size }, (_, j) => start + j))
    start += size
  }
  return groups
}
