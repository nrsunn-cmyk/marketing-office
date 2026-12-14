// 2026-11-26 (CC-BLOG-01, Master msg_af77ea257874 · msg_614e378ebc2d · msg_c37d55ec0cf7): tistory-auto-blog의 Perplexity 검색 방식·모델 설정 브라우저 저장(앱 전용).
// 모델·등급·검증은 공용 사본 ./perplexityModels.ts(같은 기준), 저장 키·회원 처리는 이 앱 소유.
// 같은 브라우저의 다른 회원이 유료 모델 선택을 이어받지 않게 회원 id별 키로만 읽고 쓴다.
// 소유자를 알 수 없는 예전 공용 키 값은 누구에게도 적용·이관하지 않는다. 회원 id가 없으면(로그아웃·확인 전) 읽지도 쓰지도 않는다.
import { validatePerplexitySetting } from './perplexityModels'

export const LEGACY_PERPLEXITY_SETTING_KEY = 'tistory-auto-blog:perplexity-setting'
export const perplexitySettingKey = (userId: string) => `tistory-auto-blog:perplexity-setting:${userId}`

/** 저장된 값이 없으면 null(=지금 Sonar). 깨진 값은 그대로 돌려줘 검사에서 오류가 나게 한다. 저장소를 못 쓰면 null. */
export function readSavedPerplexitySetting(userId: string | null | undefined): unknown {
  if (!userId) return null
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(perplexitySettingKey(userId))
  } catch {
    return null
  }
  if (raw === null) return null
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

export type PerplexitySettingSaveResult = 'saved' | 'invalid' | 'failed'

export function savePerplexitySetting(userId: string | null | undefined, setting: unknown): PerplexitySettingSaveResult {
  if (!userId) return 'failed'
  const check = validatePerplexitySetting(setting)
  if (!check.ok) return 'invalid'
  const value = check.mode === 'search_model' ? { mode: check.mode, model: check.model } : { mode: check.mode }
  try {
    window.localStorage.setItem(perplexitySettingKey(userId), JSON.stringify(value))
    return 'saved'
  } catch {
    return 'failed'
  }
}
