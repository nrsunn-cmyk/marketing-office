import { requireProgramAccess } from "@/features/autokit/shared/access";
import { PROVIDER_LABELS, getRegisteredApiKeys, type ApiKeyProvider } from "@/features/autokit/shared/api-keys";
import { ApiKeyRow } from "@/features/autokit/insta/components/settings/ApiKeyRow";
import { CopyAddress } from "@/features/autokit/insta/components/settings/CopyAddress";
import { Button } from "@/features/autokit/insta/components/ui/Button";
import { connectInstagramAccountAction, disconnectInstagramAccountAction } from "@/features/autokit/insta/lib/actions/accounts";
import { getInstaAccountForUser } from "@/features/autokit/insta/lib/instagram/memberAccount";
import { instaUrls } from "@/features/autokit/insta/lib/instagram/oauth";

const AUTH_METHOD_LABELS: Record<string, string> = {
  facebook_login: "Facebook 계정 연동",
  instagram_login: "API 키 등록 및 연동",
};


const META_PROVIDERS: ApiKeyProvider[] = ["meta_app_id", "meta_app_secret"];
// Facebook 페이지 방식 전용(2026-10-16, Instagram 로그인 방식과 앱 ID가 달라 칸 분리)
const FACEBOOK_PROVIDERS: ApiKeyProvider[] = ["facebook_app_id", "facebook_app_secret"];

// 성격별로 묶어서 어떤 키가 어떤 기능에 쓰이는지 한눈에 구분되도록 그룹핑한다.
const SECTIONS: { title: string; description: string; providers: ApiKeyProvider[] }[] = [
  {
    title: "✍️ 캡션/문구 생성 AI",
    description: "게시글 캡션·해시태그 생성에 쓰입니다. 둘 중 1개만 등록해도 됩니다.",
    providers: ["openai", "anthropic"],
  },
  {
    title: "🎨 이미지 생성 AI",
    description: "카드뉴스·피드 이미지 생성 전용입니다.",
    providers: ["gemini"],
  },
  {
    title: "🔍 주제 수집 AI",
    description: "실시간 트렌드 기반 게시글 주제 수집 전용입니다.",
    providers: ["perplexity"],
  },
  // AUTOKIT-CARDNEWS-01: 카드뉴스 스튜디오를 보이게 하면서 원본에서 독립 모드로 숨겼던 두 묶음을 원본 문구 그대로 되살림
  {
    title: "🔥 인기 게시물 수집 (선택)",
    description: "카드뉴스 「떡상 리메이크」에서 해시태그·다른 계정의 인기 게시물을 가져올 때 씁니다(apify.com 가입 → Settings → API & Integrations의 Personal API token, 매달 무료 크레딧 $5). 파란 버튼(Facebook 페이지 방식)으로 연결했다면 계정 이름 수집은 토큰 없이 인스타 공식 API로 됩니다. 공식 API가 아닌 수집이라 공개 게시물만, 본인 책임으로 사용해 주세요.",
    providers: ["apify"],
  },
  {
    title: "📷 카드뉴스 배경 무료 사진 (선택)",
    description: "카드뉴스 4단계 「배경 생성」에서 AI 대신 무료 사진을 고를 때 씁니다. 둘 중 하나만 있어도 됩니다 — Pixabay(pixabay.com/api/docs 로그인 후 Parameters의 key), Pexels(pexels.com/api 가입 후 Your API Key). 둘 다 무료이며, 다른 프로그램(감성 글귀 등)에서 이미 넣었다면 그대로 「등록됨」입니다.",
    providers: ["pixabay", "pexels"],
  },
];

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string; reason?: string }>;
}) {
  const user = await requireProgramAccess();
  const { connected, error, reason } = await searchParams;

  const [keys, account] = await Promise.all([getRegisteredApiKeys(user.id), getInstaAccountForUser(user.id)]);
  const urls = instaUrls();
  const has = (p: ApiKeyProvider) => keys[p].registered;
  // Facebook 방식은 전용 칸 또는 Instagram 칸, Instagram 방식은 Instagram 칸이 있으면 연결 단추를 보여준다
  const hasMetaKeys = (has("meta_app_id") && has("meta_app_secret")) || (has("facebook_app_id") && has("facebook_app_secret"));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="rounded-2xl border border-pink-500/30 bg-gradient-to-r from-[#131822] via-[#1a1424] to-[#131822] p-6 shadow-[0_4px_25px_rgba(225,48,108,0.15)] relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-amber-500 via-rose-500 to-purple-600" />
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-[#833AB4] via-[#FD1D1D] to-[#FCB045] text-lg shadow-[0_4px_12px_rgba(225,48,108,0.4)] ring-2 ring-pink-500/30">
            🔑
          </span>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">API키등록·플랫폼연동</h1>
            <p className="mt-1 text-xs text-slate-300">
              캡션/이미지 AI 생성용 관리자 공용 키와 인스타그램 자동 포스팅용 Meta 비즈니스 계정을 안전하게 연동합니다.
            </p>
          </div>
        </div>
      </div>

      {connected && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs font-medium text-emerald-300">
          <span>✅</span>
          <span>인스타그램 계정이 성공적으로 연결되었습니다.</span>
        </div>
      )}
      {error && (
        <div className="space-y-1 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
          <p className="font-bold">❌ 인스타그램 계정 연결에 실패했습니다.</p>
          {reason && <p className="font-mono text-[11px] text-rose-400">사유: {reason}</p>}
        </div>
      )}

      <div className="space-y-5">
        {/* 내 Meta 앱에 등록할 주소 한눈에 보기 카드 */}
        <div className="rounded-2xl border border-blue-500/30 bg-blue-500/10 p-5 shadow-xs">
          <h2 className="text-sm font-bold text-blue-300 flex items-center gap-1.5">
            <span>🧭</span> 내 Meta 앱에 등록할 주소 한눈에 보기
          </h2>
          <p className="mt-1 mb-3 text-xs text-slate-300 leading-relaxed">
            Meta 개발자 센터(developers.facebook.com › 내 앱)에서 아래 위치에 그대로 붙여넣고, 각 화면 맨 아래 [변경 내용 저장]을 꼭 눌러주세요.
          </p>
          <ol className="space-y-3.5 text-xs text-slate-200">
            <li className="space-y-1.5 bg-[#0d0f17]/70 p-3 rounded-xl border border-[#262c3d]">
              <p className="font-semibold text-slate-200">① 앱 설정 › 기본 설정 › 앱 도메인</p>
              <CopyAddress value={urls.host} />
            </li>
            <li className="space-y-1.5 bg-[#0d0f17]/70 p-3 rounded-xl border border-[#262c3d]">
              <p className="font-semibold text-blue-300">
                ② Facebook 페이지 방식: 비즈니스용 Facebook 로그인 › 설정 › 유효한 OAuth 리디렉션 URI
              </p>
              <CopyAddress value={urls.facebook_login} />
              <p className="text-[11px] text-slate-400">저장 후 같은 화면 맨 위 &quot;URI 리디렉션 유효성 검사기&quot;에 새 주소를 넣고 [URI 확인] → &quot;유효한 리디렉션 URI&quot;가 나오면 됩니다.</p>
            </li>
            <li className="space-y-1.5 bg-[#0d0f17]/70 p-3 rounded-xl border border-[#262c3d]">
              <p className="font-semibold text-emerald-300">
                ③ Instagram 로그인 방식: 이용 사례 › 맞춤 설정 › Instagram 로그인이 포함된 API 설정 › 4. Instagram 비즈니스 로그인 설정 › OAuth 리디렉션 URI
              </p>
              <CopyAddress value={urls.instagram_login} />
            </li>
            <li className="space-y-1 bg-[#0d0f17]/70 p-3 rounded-xl border border-[#262c3d]">
              <p className="font-semibold text-slate-200">④ 이 화면에 넣을 앱 ID</p>
              <p className="text-slate-400">· Facebook 페이지 방식: 앱 설정 › 기본 설정 맨 위 <b>앱 ID·앱 시크릿 코드</b> → 아래 &quot;📘 Facebook 페이지 방식용&quot; 칸</p>
              <p className="text-slate-400">· Instagram 로그인 방식: ③ 화면 맨 위 <b>Instagram 앱 ID·시크릿 코드</b> → 아래 &quot;Instagram 앱 ID&quot; 칸</p>
            </li>
            <li className="bg-[#0d0f17]/70 p-3 rounded-xl border border-[#262c3d]">
              <p className="font-semibold text-slate-200">⑤ 앱 역할 › 역할(또는 테스터)에 본인 인스타그램·Facebook 계정 추가</p>
              <p className="text-slate-400 mt-0.5">앱이 개발 모드이면 등록된 계정만 연결할 수 있습니다.</p>
            </li>
          </ol>
        </div>

        {SECTIONS.map((section) => (
          <div
            key={section.title}
            className="rounded-2xl border border-[#262c3d] bg-[#161922] p-5 shadow-xs"
          >
            <div className="mb-3.5">
              <h2 className="text-sm font-bold text-slate-100">{section.title}</h2>
              <p className="text-xs text-slate-400 mt-0.5">{section.description}</p>
            </div>
            <div className="space-y-3">
              {section.providers.map((provider) => (
                <ApiKeyRow
                  key={provider}
                  provider={provider}
                  label={PROVIDER_LABELS[provider]}
                  maskedValue={keys[provider].maskedKey ?? null}
                />
              ))}
            </div>
          </div>
        ))}

        {/* 🔑 API 키 등록 및 연동 그룹 (Instagram Login, BYOK 방식) */}
        <div className="rounded-2xl border border-[#262c3d] bg-[#161922] p-5 shadow-xs">
          <div className="mb-3.5">
            <h2 className="text-sm font-bold text-slate-100">🔑 API 키 등록 및 연동 (Meta Graph API)</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              아래 &quot;연동 계정&quot;의 기본(Facebook) 방식으로 연결이 안 될 때 쓰는 대체 연결 방법입니다. 본인 소유의 Meta 개발자 센터 &quot;Instagram API 맞춤 설정&quot; 화면에 있는 &quot;Instagram 앱 ID&quot; 및 &quot;Instagram 앱 시크릿 코드&quot;를 등록한 뒤, 아래 &quot;API 키 방식으로 연결하기&quot;를 눌러주세요.
            </p>
          </div>

          <div className="mb-3.5 space-y-2 rounded-xl bg-[#0d0f17] border border-[#262c3d] p-3.5 text-xs text-slate-300">
            <p>
              Meta App Dashboard에서 만든 앱의 유효한 OAuth 리디렉션 URI에 아래 주소를 추가로 등록해주셔야 합니다. 또한 그 앱의 &quot;역할&quot; 메뉴에서 본인 인스타그램 계정을 테스터(tester)로 추가해두어야 App Review 없이 바로 연결할 수 있습니다.
            </p>
            <CopyAddress value={urls.instagram_login} />
            <p className="text-slate-400">인스타그램 비즈니스 또는 크리에이터(전문) 계정만 연결할 수 있습니다(개인 계정 불가).</p>
          </div>

          <div className="mb-4 space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
            <p className="font-bold">⚠️ &quot;Instagram 앱 ID&quot;는 앱 화면 맨 위의 &quot;앱 ID&quot;(Facebook 앱 ID)와 다른 값입니다.</p>
            <p>
              Meta 앱 대시보드 › <b>이용 사례</b> › <b>맞춤 설정</b> › (Instagram API) › <b>Instagram 로그인이 포함된 API 설정</b> 화면 맨 위의 <b>Instagram 앱 ID</b>와 <b>Instagram 앱 시크릿 코드</b>(표시 버튼)를 넣어주세요.
            </p>
            <p>새 콜백 주소는 같은 화면의 &quot;4. Instagram 비즈니스 로그인 설정&quot;에 추가합니다.</p>
            <p className="text-rose-300 font-medium">맨 위 앱 ID를 넣으면 연결할 때 Instagram 화면에 &quot;Invalid platform app&quot; 오류가 납니다.</p>
            <p>
              이 칸은 <b>Instagram 로그인 방식</b> 전용입니다.
              <br />
              <b>Facebook 페이지로 연결하기</b> 방식은 아래 &quot;Facebook 앱 ID / 시크릿&quot; 칸(맨 위 앱 ID·앱 시크릿 코드)을 따로 등록해 쓰세요.
            </p>
          </div>

          <div className="space-y-3">
            {META_PROVIDERS.map((provider) => (
              <ApiKeyRow
                key={provider}
                provider={provider}
                label={PROVIDER_LABELS[provider]}
                maskedValue={keys[provider].maskedKey ?? null}
                helpUrl="https://developers.facebook.com/apps"
                helpLabel="Meta App Dashboard에서 발급받기"
              />
            ))}
          </div>

          <div className="mt-5 space-y-3 border-t border-[#262c3d] pt-4">
            <div>
              <h3 className="text-xs font-bold text-blue-300">📘 Facebook 페이지 방식용 (선택)</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                &quot;Facebook 페이지로 연결하기&quot;를 쓸 때만 등록합니다. Meta 앱 대시보드 › 앱 설정 › 기본 설정의 <b>앱 ID</b>와 <b>앱 시크릿 코드</b>(화면 맨 위 값)를 넣으세요. 비워 두면 예전처럼 위 칸의 값을 사용합니다.
              </p>
            </div>
            {FACEBOOK_PROVIDERS.map((provider) => (
              <ApiKeyRow
                key={provider}
                provider={provider}
                label={PROVIDER_LABELS[provider]}
                maskedValue={keys[provider].maskedKey ?? null}
                helpUrl="https://developers.facebook.com/apps"
                helpLabel="Meta App Dashboard에서 확인하기"
              />
            ))}
          </div>
        </div>

        {/* 📷 연동 계정 그룹 */}
        <div className="rounded-2xl border border-[#262c3d] bg-[#161922] p-5 shadow-xs">
          <div className="mb-3.5">
            <h2 className="text-sm font-bold text-slate-100">📷 연동 계정</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              인스타그램 비즈니스 또는 크리에이터(전문) 계정만 연결할 수 있습니다(개인 계정 불가).
            </p>
          </div>
          <div className="rounded-xl border border-[#262c3d] bg-[#0d0f17] p-4">
            {account ? (
              <div>
                <p className="text-xs text-slate-400">연결된 계정</p>
                <p className="mt-1 text-lg font-bold text-pink-300 font-mono">
                  @{account.ig_username ?? account.ig_user_id}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  연결 방식: {AUTH_METHOD_LABELS[account.auth_method] ?? account.auth_method}
                </p>
                {account.token_expires_at && (
                  <p className="mt-1 text-xs text-slate-400">
                    토큰 만료: {new Date(account.token_expires_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
                  </p>
                )}
                <form action={disconnectInstagramAccountAction} className="mt-4">
                  <Button type="submit" variant="danger">
                    연결 해제
                  </Button>
                </form>
              </div>
            ) : (
              <div>
                <p className="mb-4 text-xs text-slate-300 leading-relaxed">
                  게시글을 자동으로 게시하려면 먼저 위 &quot;API 키 등록 및 연동&quot;에서 관리자 공용 Meta 앱(App ID/Secret)을 등록한 뒤, 인스타그램 계정을 연결해야 합니다.
                </p>
                {hasMetaKeys ? (
                  <div className="space-y-3">
                    <form action={connectInstagramAccountAction}>
                      <input type="hidden" name="method" value="facebook_login" />
                      <Button type="submit" variant="facebook">Facebook 페이지로 연결하기</Button>
                    </form>
                    <div className="space-y-1.5 text-xs text-slate-400">
                      <p>Facebook 로그인 방식은 내 Meta 앱의 유효한 OAuth 리디렉션 URI에 아래 주소를 추가해야 합니다.</p>
                      <CopyAddress value={urls.facebook_login} />
                    </div>
                    <form action={connectInstagramAccountAction}>
                      <input type="hidden" name="method" value="instagram_login" />
                      <Button type="submit" variant="instagram">
                        Instagram 로그인 방식으로 연결하기
                      </Button>
                    </form>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Meta 앱 ID/Secret을 등록하면 연결 버튼이 나타납니다.</p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ⏰ 예약 발행 (v1.25) */}
        <div className="rounded-2xl border border-[#262c3d] bg-[#161922] p-5 shadow-xs">
          <div className="mb-3.5">
            <h2 className="text-sm font-bold text-slate-100">⏰ 예약 발행</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              예약한 글을 정한 시각에 관리자 공용 cron-job.org가 1분마다 확인해 자동으로 올립니다. 무료 키를 한 번 넣어 두면 예약할 때 자동으로 켜지고, 남은 예약이 없으면 자동으로 멈춥니다. 즉시 게시는 이 키 없이도 됩니다.
            </p>
          </div>
          <p className="mb-2 text-xs font-semibold text-slate-200">cron-job.org API 키</p>
          <ol className="mb-3 list-decimal space-y-1 pl-4 text-xs text-slate-400">
            <li><a className="font-semibold text-pink-400 underline" href="https://console.cron-job.org/signup" target="_blank" rel="noopener noreferrer">cron-job.org</a> 무료 가입 → 이메일 인증 → 로그인</li>
            <li>콘솔 <strong className="text-slate-200">Settings → API</strong> → <strong className="text-slate-200">Create API key</strong> → 키 복사 (<strong className="text-slate-200">IP 제한은 켜지 마세요</strong>)</li>
            <li>아래에 붙여 넣고 저장. 쓰레드에서 이미 넣었다면 그대로 씁니다.</li>
          </ol>
          <ApiKeyRow
            provider="cronjob_org_api_key"
            label={PROVIDER_LABELS.cronjob_org_api_key}
            maskedValue={keys.cronjob_org_api_key.maskedKey ?? null}
          />
        </div>

      </div>
    </div>
  );
}
