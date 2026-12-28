import 'server-only'
import { BlockedUrlError, safeFetch } from '@/features/autokit/tistory/utils/safeFetch'

// v1.86 (BLC-12): 네 프로그램(블로그·티스토리·인스타·쓰레드)의 「주소로 글 수집」은 safeFetch로만 가져온다 — 내부·사설 주소 차단, 리디렉트마다 재검사,
// 15초 제한, 본문은 3MB까지만 읽는다(넘으면 중단).
const FETCH_TIMEOUT_MS = 15_000
const FETCH_MAX_BYTES = 3 * 1024 * 1024
const TIMEOUT_MESSAGE = `페이지가 ${FETCH_TIMEOUT_MS / 1000}초 안에 응답하지 않았습니다. 잠시 뒤 다시 시도하거나 다른 주소를 넣어주세요.`
const isTimeout = (error: unknown) => error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')

async function readLimited(response: Response, maxBytes = FETCH_MAX_BYTES): Promise<ArrayBuffer> {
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
export async function fetchHtml(url: string, userAgent = 'Mozilla/5.0 (compatible; Blog-Collector/1.0)'): Promise<string> {
  let response: Response
  try {
    ;({ response } = await safeFetch(url, {
      headers: { 'User-Agent': userAgent },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }))
  } catch (error) {
    if (error instanceof BlockedUrlError) throw new Error(error.message)
    if (isTimeout(error)) throw new Error(TIMEOUT_MESSAGE)
    throw new Error('페이지에 연결하지 못했습니다. 주소를 확인해주세요.')
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`페이지를 가져오지 못했습니다. (${response.status})`)
  }
  const buffer = await readLimited(response).catch((error) => {
    throw isTimeout(error) ? new Error(TIMEOUT_MESSAGE) : error
  })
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
