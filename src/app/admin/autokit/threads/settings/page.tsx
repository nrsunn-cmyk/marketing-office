import { requireProgramAccess } from "@/features/autokit/shared/access";
import { PROVIDER_LABELS, getRegisteredApiKeys, type ApiKeyProvider } from "@/features/autokit/shared/api-keys";
import { ApiKeyRow } from "@/features/autokit/threads/components/settings/ApiKeyRow";
import { CopyAddress } from "@/features/autokit/threads/components/settings/CopyAddress";
import { PhotoKeyCheckButton } from "@/features/autokit/threads/components/settings/PhotoKeyCheckButton";
import { ThreadsMetaAddressSummary } from "@/features/autokit/threads/components/settings/ThreadsMetaAddressSummary";
import { Button } from "@/features/autokit/threads/components/ui/Button";
import { connectThreadsAccountAction, disconnectThreadsAccountAction } from "@/features/autokit/threads/lib/actions/accounts";
import { threadsUrls } from "@/features/autokit/threads/lib/threads/callback-url";
import { getThreadsAccountForUser } from "@/features/autokit/threads/lib/threads/memberAccount";

const PROVIDERS: ApiKeyProvider[] = ["openai", "gemini", "perplexity"];
const META_PROVIDERS: ApiKeyProvider[] = ["threads_app_id", "threads_app_secret"];

// threads-affiliate-poster의 /settings와 동일하게, "API키등록"과 "플랫폼연동"(Threads 계정
// 연결)을 별도 메뉴/페이지로 나누지 않고 한 화면에 섹션 블록으로 합쳤다 — 사이드바 메뉴도
// "API키등록·플랫폼연동" 하나로 합치면서 기존 /accounts 페이지를 여기로 흡수했다(2026-09-12).
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string }>;
}) {
  const user = await requireProgramAccess();
  const { connected, error } = await searchParams;

  const [keys, account] = await Promise.all([getRegisteredApiKeys(user.id), getThreadsAccountForUser(user.id)]);
  const urls = threadsUrls();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="mb-2 text-2xl font-bold text-white tracking-tight">API키등록·플랫폼연동</h1>
        <p className="text-sm text-neutral-400">
          게시글/이미지 생성요청 전 관리자 공용 API키를 등록하고, 게시글을 올릴 Threads 계정을
          연결해주세요.
        </p>
      </div>

      {connected && (
        <div className="rounded-lg border border-green-300 bg-green-50 p-4 text-sm text-green-800">
          Threads 계정이 성공적으로 연결되었습니다.
        </div>
      )}
      {error === "meta_app_missing" && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          설정 페이지에서 관리자 공용 Threads 앱 ID / Threads 앱 시크릿 코드를 먼저 등록해주세요.
        </div>
      )}
      {error && error !== "meta_app_missing" && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          Threads 계정 연결에 실패했습니다. 다시 시도해주세요.
        </div>
      )}

      <ThreadsMetaAddressSummary />

      <section className="rounded-2xl border-2 border-neutral-300 bg-neutral-100 p-5 shadow-sm">
        <div className="mb-3">
          <h2 className="text-sm font-bold text-neutral-900">🤖 콘텐츠 생성 AI 키</h2>
          <p className="text-xs text-neutral-500">게시글 작성, 카드뉴스 이미지 생성, 실시간 주제 수집에 쓰이는 AI 키입니다</p>
        </div>
        <div className="space-y-3">
          {PROVIDERS.map((provider) => (
            <ApiKeyRow
              key={provider}
              provider={provider}
              label={PROVIDER_LABELS[provider]}
              maskedValue={keys[provider].maskedKey ?? null}
            />
          ))}
        </div>
      </section>

      <section className="rounded-2xl border-2 border-neutral-300 bg-neutral-100 p-5 shadow-sm" data-photo-keys>
        <div className="mb-3">
          <h2 className="text-sm font-bold text-neutral-900">📷 글 첨부 무료 사진 (선택)</h2>
          <p className="text-xs text-neutral-500">
            새 글의 「무료 사진으로 추가」에서 씁니다. 둘 중 하나만 있어도 됩니다 — 둘 다 무료 발급:{" "}
            <a href="https://pixabay.com/api/docs/" target="_blank" rel="noopener noreferrer" className="underline">Pixabay 키 받기</a>
            {" · "}
            <a href="https://www.pexels.com/api/" target="_blank" rel="noopener noreferrer" className="underline">Pexels 키 받기</a>.
          </p>
        </div>
        <div className="space-y-3">
          {(["pixabay", "pexels"] as const).map((provider) => (
            <ApiKeyRow
              key={provider}
              provider={provider}
              label={PROVIDER_LABELS[provider]}
              maskedValue={keys[provider].maskedKey ?? null}
            />
          ))}
          {(["pixabay", "pexels"] as const)
            .filter((provider) => keys[provider].registered)
            .map((provider) => (
              <PhotoKeyCheckButton key={`check-${provider}`} provider={provider} />
            ))}
        </div>
      </section>

      <section className="rounded-2xl border-2 border-neutral-300 bg-neutral-100 p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="text-sm font-bold text-neutral-900">🧵 Threads 계정 연결</h2>
          <p className="text-xs text-neutral-500">게시글을 자동으로 게시할 Threads 계정을 연결합니다(OAuth).</p>
        </div>

        <div className="mb-4 space-y-2 text-xs text-neutral-500">
          <p>
            Meta 앱이 아직 개발(Development) 모드이기 때문에, 그 앱의 &quot;역할&quot; 메뉴에서
            테스터(tester)로 등록된 계정만 연결이 됩니다. 본인 명의로 Meta 앱을 직접 만들고
            아래 두 값(Threads 앱 ID / Threads 앱 시크릿 코드)을 등록한 뒤, 그 앱의 유효한 OAuth 리디렉션 URI에
            아래 콜백 주소를 추가하고, &quot;역할&quot; 메뉴에서 본인 쓰레드 계정을 테스터로
            추가해주셔야 연결할 수 있습니다.
          </p>
          <CopyAddress value={urls.callback} />
        </div>

        <div className="mb-4 space-y-3">
          {META_PROVIDERS.map((provider) => (
            <ApiKeyRow
              key={provider}
              provider={provider}
              label={PROVIDER_LABELS[provider]}
              maskedValue={keys[provider].maskedKey ?? null}
            />
          ))}
        </div>

        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          {account ? (
            <div>
              <p className="text-sm text-neutral-500">연결된 계정</p>
              <p className="mt-1 text-lg font-medium text-neutral-900">
                @{account.username ?? account.threads_user_id}
              </p>
              {account.token_expires_at && (
                <p className="mt-1 text-xs text-neutral-500">
                  토큰 만료: {new Date(account.token_expires_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
                </p>
              )}
              <form action={disconnectThreadsAccountAction} className="mt-2">
                <Button type="submit" variant="danger">
                  연결 해제
                </Button>
              </form>
            </div>
          ) : (
            <div>
              <p className="mb-4 text-sm text-neutral-600">
                게시글을 자동으로 게시하려면 먼저 Threads 계정을 연결해야 합니다.
              </p>
              <form action={connectThreadsAccountAction}>
                <Button type="submit">Threads 계정 연결하기</Button>
              </form>
            </div>
          )}
        </div>
      </section>

      <section className="rounded-2xl border-2 border-neutral-300 bg-neutral-100 p-5 shadow-sm">
        <div className="mb-3">
          <h2 className="text-sm font-bold text-neutral-900">⏰ 예약 발행</h2>
          <p className="text-xs text-neutral-500">
            예약한 글을 정한 시각에 관리자 공용 cron-job.org가 1분마다 확인해 자동으로 올립니다. 무료 키를 한 번 넣어 두면 예약할 때 자동으로 켜지고, 남은 예약이 없으면 자동으로 멈춥니다. 즉시 게시는 이 키 없이도 됩니다.
          </p>
        </div>
        <p className="mb-2 text-xs font-semibold text-neutral-800">cron-job.org API 키</p>
        <ol className="mb-3 list-decimal space-y-1 pl-4 text-xs text-neutral-600">
          <li><a className="font-semibold underline" href="https://console.cron-job.org/signup" target="_blank" rel="noopener noreferrer">cron-job.org</a> 무료 가입 → 이메일 인증 → 로그인</li>
          <li>콘솔 <strong>Settings → API</strong> → <strong>Create API key</strong> → 키 복사 (<strong>IP 제한은 켜지 마세요</strong>)</li>
          <li>아래에 붙여 넣고 저장. 이 키는 인스타 예약에서도 그대로 씁니다.</li>
        </ol>
        <ApiKeyRow
          provider="cronjob_org_api_key"
          label={PROVIDER_LABELS.cronjob_org_api_key}
          maskedValue={keys.cronjob_org_api_key.maskedKey ?? null}
        />
      </section>

    </div>
  );
}
