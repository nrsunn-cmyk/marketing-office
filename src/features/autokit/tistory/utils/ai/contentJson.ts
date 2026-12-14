import 'server-only'
import type { ContentProvider } from './contentModels'
import { openAIGenerationParams } from './openaiRequestParams'

// 회원이 고른 플랫폼의 본인 키만 받는다(운영자 키 폴백 없음).

function extractJson(value: string): Record<string, unknown> {
  const trimmed = value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  return JSON.parse(trimmed) as Record<string, unknown>
}

// 2026-10-22: 글 생성 AI 호출 시간 제한 — 글 생성 경로(maxDuration 300초)에서 이미지 생성 시간을 남기도록 150초.
// 시간이 넘으면 요청을 끊고 안내한다(자동 재시도 없음 — 이미 처리 중이던 요청에 요금이 나갈 수 있어 이중 과금을 피함).
export const CONTENT_TIMEOUT_MS = 150_000

export async function timedFetch(provider: string, url: string, init: RequestInit, timeoutMs = CONTENT_TIMEOUT_MS): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new Error(`${provider} 글 생성이 ${Math.round(timeoutMs / 1000)}초 안에 끝나지 않았습니다. 잠시 뒤 다시 시도하거나 더 빠른 모델을 골라 주세요.`)
    }
    throw error
  }
}

function safeError(provider: string, status: number, body: string) {
  const detail = body.replace(/AIza[\w-]{20,}|sk-[\w-]{20,}/g, '[API 키 숨김]').replace(/\s+/g, ' ').slice(0, 200)
  return new Error(`${provider} 글 생성 요청에 실패했습니다. (${status}${detail ? `: ${detail}` : ''})`)
}

export async function generateContentJson(params: {
  provider: ContentProvider
  apiKey: string
  model: string
  system: string
  user: string
}): Promise<Record<string, unknown>> {
  const { provider, apiKey, model, system, user } = params

  if (provider === 'anthropic') {
    const response = await timedFetch('Claude', 'https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      // 한국어 장문(공백 제외 2,000자 이상) + JSON이라 넉넉하게 잡는다.
      body: JSON.stringify({ model, max_tokens: 12000, system, messages: [{ role: 'user', content: user }] }),
    })
    if (!response.ok) throw safeError('Claude', response.status, await response.text().catch(() => ''))
    const data = (await response.json()) as { content?: { type?: string; text?: string }[] }
    const text = data.content?.filter((block) => block.type === 'text').map((block) => block.text ?? '').join('').trim()
    if (!text) throw new Error('Claude가 본문 결과를 반환하지 않았습니다.')
    return extractJson(text)
  }

  if (provider === 'gemini') {
    const response = await timedFetch('Gemini', 
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: user }] }],
          systemInstruction: { parts: [{ text: system }] },
          generationConfig: { responseMimeType: 'application/json' },
        }),
      },
    )
    if (!response.ok) throw safeError('Gemini', response.status, await response.text().catch(() => ''))
    const data = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
    const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim()
    if (!text) throw new Error('Gemini가 본문 결과를 반환하지 않았습니다.')
    return extractJson(text)
  }

  // GPT-5 이상은 temperature를 기본값만 허용하므로 GPT-4 계열에만 지정한다.
  const response = await timedFetch('OpenAI', 'https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: { type: 'json_object' },
      ...openAIGenerationParams(model, { temperature: 0.65 }),
    }),
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    // 최신 모델 중 Chat Completions를 지원하지 않는 모델은 Responses API로 한 번 더 보낸다
    // 2026-11-21 (CC-BLOG-01, 기준 ai-auto-blog 720efa08c): 모델·엔드포인트 전환 안내가 명시된 오류에서만 다시 보낸다.
    // 일반 옵션 오류(unsupported_parameter 등)·401/403/429/500에는 별도 호출 없이 실패로 둔다(이중 과금 방지).
    if (shouldSwitchToResponses(response.status, body)) {
      return generateOpenAIResponsesJson({ apiKey, model, system, user })
    }
    throw safeError('OpenAI', response.status, body)
  }
  const data = (await response.json()) as { choices?: { message?: { content?: string } }[] }
  const text = data.choices?.[0]?.message?.content?.trim()
  if (!text) throw new Error('OpenAI가 본문 결과를 반환하지 않았습니다.')
  return extractJson(text)
}

/**
 * Chat Completions 거절을 Responses로 다시 보낼지 판단한다(순수 함수, 시험 대상).
 * 허용: 400/404이면서, 옵션 오류가 아니고(error.code unsupported_parameter/unsupported_value·error.param 없음),
 * 오류 문구가 Responses 엔드포인트를 쓰라고 하거나 이 모델이 Chat Completions를 지원하지 않는다고 명시한 경우.
 */
export function shouldSwitchToResponses(status: number, body: string): boolean {
  if (status !== 400 && status !== 404) return false
  let message = body
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown; code?: unknown; param?: unknown } }
    const err = parsed?.error
    if (err) {
      if (err.code === 'unsupported_parameter' || err.code === 'unsupported_value') return false
      if (typeof err.param === 'string' && err.param) return false
      if (typeof err.message === 'string') message = err.message
    }
  } catch {
    // JSON이 아니면 원문 그대로 검사
  }
  // 엄격 판정(Master msg_5494b960f873): 이름 언급·참고 주소·권한·JSON 형식 오류는 전환하지 않는다.
  // 허용 1 — 현재 경로 비호환 명시: 「This is not a chat model and thus not supported in the v1/chat/completions endpoint」 류
  // 허용 2 — 직접 전환 권고: 「only supported in v1/responses」·「please use (the) Responses API」·「use … instead」·「use … for this model」
  const RESP = '(?:/?v1/responses|(?:the )?responses api)'
  const pathIncompatible =
    /\b(?:this model|this is not a chat model)\b[^.]{0,80}\b(?:not supported|does not support|unsupported)\b[^.]{0,30}\b(?:v1\/)?chat\/completions\b/i.test(message)
  // 전환 권고 문구는 엔드포인트가 목적어로 끝나야 한다(문장 끝·「instead」·「for this model」·「and not …」) —
  // 「Responses API reference」처럼 문서를 가리키는 말은 제외. 앞에 부정어(not·never·cannot·n't)가 있으면 제외(Master msg_74806cac0298).
  const TAIL = '(?: endpoint)?(?=\\s*(?:[.!;]|$|\\binstead\\b|\\bfor this model\\b|\\band not\\b))'
  const switchPatterns = [
    new RegExp(`\\bonly (?:supported|available) (?:in|on|via|through|with) ${RESP}${TAIL}`, 'gi'),
    new RegExp(`\\bplease use ${RESP}${TAIL}`, 'gi'),
    new RegExp(`\\buse ${RESP}(?: endpoint)? (?:instead|for this model)\\b`, 'gi'),
  ]
  // 부정어는 같은 문장 안에서만 본다(앞 문장의 not은 영향 없음, 같은 문장이면 거리와 관계없이 부정) — Master msg_4c9ffbff9787.
  // 문장 경계: 마침표·느낌표·물음표·쌍반점 뒤에 공백/끝(「gpt-6.2」 같은 모델 이름의 점은 경계 아님).
  const sentencePrefix = (index: number) => {
    const before = message.slice(0, index)
    let cut = 0
    for (const m of before.matchAll(/[.!?;](?=\s|$)/g)) cut = (m.index ?? 0) + 1
    return before.slice(cut)
  }
  const sentenceSuffix = (index: number) => {
    const after = message.slice(index)
    const end = after.search(/[.!?;](?=\s|$)/)
    return end < 0 ? after : after.slice(0, end)
  }
  // 부정의 대상 구별(Master msg_028c0d100a48): 부정어가 속한 절에 Chat Completions가 나오면 그 부정은 Chat을 향한 것이라
  // Responses 부정으로 보지 않는다. 그 밖의 부정은 Responses(또는 모호)를 향한 것으로 보고 전환하지 않는다(모호하면 1회 마감).
  const NEGATION = /\b(?:not|never|cannot|no longer)\b|n't\b/gi
  const CHAT = /chat\/completions|chat completions/i
  // 절(쉼표·쌍점·and·but으로 나뉜 구간) 단위로 본다 — 「Chat Completions does not support…」처럼 Chat이 주어인 경우도 Chat 부정.
  const clauseAround = (text: string, pos: number) => {
    let start = 0
    let end = text.length
    for (const m of text.matchAll(/,|:|\band\b|\bbut\b/gi)) {
      const i = m.index ?? 0
      if (i < pos) start = i + m[0].length
      else { end = i; break }
    }
    return text.slice(start, end)
  }
  const negatesResponses = (text: string) =>
    Array.from(text.matchAll(NEGATION)).some((m) => !CHAT.test(clauseAround(text, m.index ?? 0)))
  const negated = (index: number) => negatesResponses(sentencePrefix(index))
  // 모순 검사: 같은 경로(Responses)를 「쓰라/거기서만 된다」는 표현이 하나라도 부정돼 있으면 지시가 모순이라 다시 보내지 않는다.
  const responsesMentions = [
    new RegExp(`\\buse ${RESP}`, 'gi'),
    new RegExp(`\\b(?:supported|available) (?:in|on|via|through|with) ${RESP}`, 'gi'),
  ]
  // 능동형 모순: 「Responses API does not support this model」처럼 Responses가 주어이고 뒤에서 부정되는 경우도 모순으로 본다.
  // 목적어 부정(Master msg_60b1d6dbc9d2): 「This model does not support the Responses API」처럼 Responses 앞 같은 절에서
  // Chat이 아닌 대상을 부정하면 역시 모순이다(같은 negated 판정 재사용 — Chat 부정 절은 제외됨).
  const activelyNegated = Array.from(message.matchAll(new RegExp(RESP, 'gi'))).some(
    (m) => negatesResponses(sentenceSuffix((m.index ?? 0) + m[0].length)) || negated(m.index ?? 0),
  )
  const contradicted =
    activelyNegated || responsesMentions.some((re) => Array.from(message.matchAll(re)).some((m) => negated(m.index ?? 0)))
  if (contradicted) return false
  const directSwitch = switchPatterns.some((re) => Array.from(message.matchAll(re)).some((m) => !negated(m.index ?? 0)))
  return pathIncompatible || directSwitch
}

async function generateOpenAIResponsesJson(params: { apiKey: string; model: string; system: string; user: string }) {
  const response = await timedFetch('OpenAI', 'https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${params.apiKey}` },
    body: JSON.stringify({
      model: params.model,
      instructions: params.system,
      input: params.user,
      text: { format: { type: 'json_object' } },
    }),
  })
  if (!response.ok) throw safeError('OpenAI', response.status, await response.text().catch(() => ''))
  const data = (await response.json()) as {
    output_text?: string
    output?: { content?: { type?: string; text?: string }[] }[]
  }
  const text = (
    data.output_text ??
    data.output?.flatMap((item) => item.content ?? []).filter((part) => part.type === 'output_text').map((part) => part.text ?? '').join('')
  )?.trim()
  if (!text) throw new Error('OpenAI가 본문 결과를 반환하지 않았습니다.')
  return extractJson(text)
}
