import { requireProgramAccess } from '@/features/autokit/shared/access'
import { PROVIDER_LABELS, getRegisteredApiKeys, type ApiKeyProvider } from '@/features/autokit/shared/api-keys'
import { ApiKeyRow } from '@/features/autokit/tistory/components/settings/ApiKeyRow'
import { GuideLinkButton } from '@/features/autokit/tistory/components/settings/GuideLinkButton'
import { ImageStorageNotice } from '@/features/autokit/tistory/components/settings/ImageStorageNotice'
import { ExtensionSettings } from '@/features/autokit/tistory/components/settings/ExtensionSettings'

// 본문 생성은 OpenAI·Claude·Gemini 중 고른 플랫폼의 키, 이미지 생성은 Gemini 키, 글감 수집은 Perplexity 키, 유튜브 쇼츠 떡상 분석은 YouTube Data API 키(+ 분석용 Gemini 또는 OpenAI 키)를 쓴다(2026-10-01, 쇼츠 분석 v1.66).
const ALL_PROVIDERS: ApiKeyProvider[] = ['openai', 'anthropic', 'gemini', 'perplexity', 'youtube_api_key']

// 원본 「AI 모델 API 키」 섹션의 등록 순서(OpenAI·Anthropic·Google·Perplexity)와 같다.
const GUIDE_LINKS: { guideId: string; label: string }[] = [
  { guideId: '1c5c24e2-15d4-49b8-b907-0ac6843dee3a', label: 'OpenAI API 키 발급받기' },
  { guideId: 'd03f65c2-efbb-421f-a041-a075562e3b7a', label: 'Anthropic Claude API 키 발급받기' },
  { guideId: 'f442cd37-f1e0-42a7-a3de-f9a9acf47cc4', label: 'Google Gemini API 키 발급받기' },
  { guideId: '1df95d8b-6a27-4de0-b1d9-8bbc218534ad', label: 'Perplexity API 키 발급받기' },
  { guideId: '72d39d06-a7ca-4ab0-8327-f9bb085ac394', label: 'YouTube Data API 키 발급받기 (쇼츠 검색·분석용)' },
]

// 원본은 브라우저가 DB에서 키를 읽었다. 이 앱은 서버에서 읽어 가린 값만 넘긴다(키는 자동화 도구 공용, 암호로 보관).
export default async function SettingsPage() {
  const user = await requireProgramAccess()
  const keys = await getRegisteredApiKeys(user.id)
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="mb-2 text-2xl font-bold text-zinc-900">API 키 설정</h1>
      <p className="mb-6 text-sm text-zinc-600">
        AI 글·이미지 생성은 여기 등록한 관리자 공용 API 키로 동작합니다. 한 번 등록하면
        모든 자동화 도구와 관리자 계정이 함께 쓰며, 다음부터 다시 입력하지 않아도 됩니다.
      </p>

      <div className="space-y-6">
        <section className="rounded-2xl border border-zinc-200 bg-zinc-50 p-5">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-zinc-900">🤖 AI 모델 API 키</h2>
            <p className="text-xs text-zinc-500">
              본문 생성에는 AI 글쓰기 화면에서 고른 플랫폼(OpenAI·Anthropic·Gemini)의 키가, 이미지
              생성에는 Gemini 키가, &quot;글감 수집&quot;에는 Perplexity 키가 쓰입니다. 등록해야 해당 기능이
              동작합니다.
            </p>
          </div>
          <div className="space-y-3">
            {ALL_PROVIDERS.map((provider) => (
              <ApiKeyRow
                key={provider}
                provider={provider}
                label={PROVIDER_LABELS[provider]}
                maskedValue={keys[provider]?.maskedKey ?? null}
                userId={user.id}
              />
            ))}
          </div>
        </section>

        <ExtensionSettings />

        <ImageStorageNotice />

        <section className="rounded-2xl border border-zinc-200 bg-zinc-50 p-5">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-zinc-900">📖 연동 매뉴얼</h2>
            <p className="text-xs text-zinc-500">
              이 프로그램에서 사용하는 API 키 발급 방법을 팝업창으로 열어 옆에 두고 그대로 따라 할
              수 있습니다.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {GUIDE_LINKS.map((guide) => (
              <GuideLinkButton key={guide.guideId} guideId={guide.guideId} label={guide.label} />
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
