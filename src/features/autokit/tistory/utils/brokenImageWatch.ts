// 2026-11-21 (CC-BLOG-01, BLOG-POST-EXPIRED-IMAGE-FALLBACK): 글 본문 안 이미지가 불러와지지 않은 개수를 센다.
// 30일 보관 정리로 이미지 파일이 먼저 지워진 글에서 회원에게 안내를 보여 주기 위한 화면 전용 기능이다.
// 본문 HTML·이미지 요소는 바꾸지 않고(재시도·삭제·대체 이미지 없음), 실패한 이미지 수만 알린다.
// 본문은 dangerouslySetInnerHTML로 그려져 React 이벤트를 붙일 수 없으므로, 감싸는 칸에서 error를 캡처 단계로 받는다(error는 위로 전파되지 않음).

import { useEffect, useState } from 'react'

type WatchedImage = { tagName?: string; complete?: boolean; naturalWidth?: number; getAttribute?: (name: string) => string | null }
type WatchedContainer = {
  addEventListener: (type: 'error', listener: (event: { target: unknown }) => void, capture: boolean) => void
  removeEventListener: (type: 'error', listener: (event: { target: unknown }) => void, capture: boolean) => void
  querySelectorAll: (selector: 'img') => ArrayLike<WatchedImage>
}

const isImage = (node: unknown): node is WatchedImage =>
  Boolean(node) && String((node as WatchedImage).tagName ?? '').toUpperCase() === 'IMG'

const hasSource = (img: WatchedImage) => Boolean(img.getAttribute?.('src')?.trim())

/**
 * 본문 칸의 이미지 중 불러오지 못한 것의 개수를 onChange로 알린다.
 * 시작할 때 이미 실패한 이미지(감시 전에 끝난 경우)도 세며, 시작 직후 현재 개수(0 포함)를 한 번 알린다.
 * 돌려주는 함수를 부르면 감시를 멈춘다.
 */
export function watchBrokenImages(container: WatchedContainer, onChange: (count: number) => void): () => void {
  const broken = new Set<WatchedImage>()
  for (const img of Array.from(container.querySelectorAll('img'))) {
    if (hasSource(img) && img.complete === true && img.naturalWidth === 0) broken.add(img)
  }
  const listener = (event: { target: unknown }) => {
    const target = event.target
    if (!isImage(target) || !hasSource(target) || broken.has(target)) return
    broken.add(target)
    onChange(broken.size)
  }
  container.addEventListener('error', listener, true)
  onChange(broken.size)
  return () => container.removeEventListener('error', listener, true)
}

export const brokenImageNotice = (count: number) =>
  `본문 이미지 ${count}개를 불러오지 못했습니다. 이 프로그램은 만든 지 30일이 지난 이미지를 자동으로 삭제하므로, 보관 기간이 지나 삭제되었을 수 있습니다.`

/**
 * 2026-11-22 (CC-BLOG-01, TISTORY-IMAGE-NOTICE-RERENDER-FIX): 글 상세 화면용 훅(ai-auto-blog 2f88499da와 같은 방식).
 * 본문 칸을 콜백 ref로 state에 받아, 칸이 새로 생기거나(같은 HTML 재조회로 로딩 화면 뒤 다시 그려짐) HTML이 바뀔 때마다
 * 이전 감시를 멈추고 개수를 0으로 비운 뒤 새 칸에 다시 붙인다. 칸이 사라지면 정리 단계가 감시를 멈추고 개수를 비운다.
 */
export function useBrokenImageWatch(html: string): { ref: (el: HTMLElement | null) => void; count: number } {
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!container) return // 칸이 사라질 때 개수는 이전 감시의 정리 단계가 이미 비웠다.
    const stop = watchBrokenImages(container, setCount)
    return () => {
      stop()
      setCount(0)
    }
  }, [container, html])
  return { ref: setContainer, count }
}
