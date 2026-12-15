import { requireProgramAccess } from "@/features/autokit/shared/access";
import { PROVIDER_LABELS, getRegisteredApiKeys, type ApiKeyProvider } from "@/features/autokit/shared/api-keys";
import { ApiKeyRow } from "@/features/autokit/blog/components/settings/ApiKeyRow";
import { ExtensionSettings } from "@/features/autokit/blog/components/settings/ExtensionSettings";

const PROVIDERS: ApiKeyProvider[] = ["openai", "anthropic", "gemini", "perplexity", "youtube_api_key"];

export default async function SettingsPage() {
  const user = await requireProgramAccess();
  const keys = await getRegisteredApiKeys(user.id);
  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="mb-2 text-2xl font-bold text-zinc-900">API 키 설정</h1>
      <p className="mb-6 text-sm text-zinc-600">AI 글·이미지 생성은 여기 등록한 관리자 공용 API 키로 동작합니다. 키는 암호로 바꿔 보관하며, 한 번 등록하면 모든 자동화 도구와 관리자 계정이 함께 씁니다.</p>
      <div className="space-y-6">
        <section className="rounded-2xl border border-zinc-200 bg-zinc-50 p-5">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-zinc-900">🤖 AI 모델 API 키</h2>
            <p className="text-xs text-zinc-500">
              본문 생성에는 AI 글쓰기 화면에서 고른 플랫폼(OpenAI·Anthropic·Gemini)의 키가, 이미지 생성에는 Gemini 키가, 글감 수집에는 OpenAI·Perplexity 키가, 쇼츠 분석에는 YouTube 키가 쓰입니다.
            </p>
          </div>
          <div className="space-y-3">
            {PROVIDERS.map((p) => (
              <ApiKeyRow key={p} provider={p} label={PROVIDER_LABELS[p]} maskedValue={keys[p]?.maskedKey ?? null} />
            ))}
          </div>
        </section>
        <ExtensionSettings />
      </div>
    </div>
  );
}
