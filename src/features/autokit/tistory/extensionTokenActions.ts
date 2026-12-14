'use server'

import crypto from 'node:crypto'
import { checkProgramAccessApi } from '@/features/autokit/shared/access'
import { createAdminClient } from '@/features/autokit/shared/supabase'

// 티스토리 크롬 확장 연동 토큰 발급·조회·폐기(2026-10-01). 로그인만이 아니라 tistory-auto-blog 이용 권한까지 확인한다.
export type ExtensionToken = { id: string; label: string | null; created_at: string; last_used_at: string | null }

const DEFAULT_LABEL = '티스토리 크롬 확장'

export async function listExtensionTokens(): Promise<{ tokens?: ExtensionToken[]; error?: string }> {
  const access = await checkProgramAccessApi()
  if (!access.allowed) return { error: access.error }
  const { data, error } = await (await createAdminClient())
    .from('autokit_tistory_extension_tokens')
    .select('id, label, created_at, last_used_at')
    .eq('user_id', access.user.id)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
  if (error) return { error: error.message }
  return { tokens: data ?? [] }
}

export async function createExtensionToken(label: string): Promise<{ token?: string; item?: ExtensionToken; error?: string }> {
  const access = await checkProgramAccessApi()
  if (!access.allowed) return { error: access.error }
  const rawToken = `pat_${crypto.randomBytes(32).toString('hex')}`
  const { data, error } = await (await createAdminClient())
    .from('autokit_tistory_extension_tokens')
    .insert({
      user_id: access.user.id,
      label: label.trim().slice(0, 60) || DEFAULT_LABEL,
      token_hash: crypto.createHash('sha256').update(rawToken).digest('hex'),
    })
    .select('id, label, created_at, last_used_at')
    .single()
  if (error) return { error: error.message }
  return { token: rawToken, item: data }
}

export async function revokeExtensionToken(id: string): Promise<{ ok?: true; error?: string }> {
  const access = await checkProgramAccessApi()
  if (!access.allowed) return { error: access.error }
  const { error } = await (await createAdminClient())
    .from('autokit_tistory_extension_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', access.user.id)
  return error ? { error: error.message } : { ok: true }
}

// 2026-10-23: 자동 연결이 성공한 뒤, 같은 회원의 다른 「확장 자동 연결」 코드 중 한 번도 쓰이지 않았거나 30일 넘게 안 쓰인 것만 폐기한다
export async function retireStaleAutoTokens(keepId: string): Promise<{ ok?: boolean; error?: string }> {
  const access = await checkProgramAccessApi()
  if (!access.allowed) return { error: access.error }
  const cutoff = new Date(Date.now() - 30 * 86400000).toISOString()
  const { error } = await (await createAdminClient())
    .from('autokit_tistory_extension_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_id', access.user.id)
    .is('revoked_at', null)
    .like('label', '확장 자동 연결%')
    .neq('id', keepId)
    .or(`last_used_at.is.null,last_used_at.lt.${cutoff}`)
  return error ? { error: error.message } : { ok: true }
}
