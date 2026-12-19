import Link from "next/link";
import { CodeLine } from "@/features/autokit/wordpress/components/ui/CopyButton";
import { SITE_URL, MAIN_SITE_URL, KEYS_URL, KEYS_LABEL, SHARED_NOTE, GOOGLE_APP_GUIDE_URL } from "@/features/autokit/wordpress/lib/deployment";

const REDIRECT = `${SITE_URL}/admin/autokit/wordpress/api/oauth/google/callback`;
const HTACCESS = 'SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1';

const STEPS = [
  { n: 1, icon: "🔑", title: "AI 키 등록", desc: "원고는 Claude, 이미지는 Gemini 키(관리자 공용)", time: "2분" },
  { n: 2, icon: "🅦", title: "워드프레스 연결", desc: "응용 비밀번호 한 번", time: "3분" },
  { n: 3, icon: "🅑", title: "구글 블로그 연결", desc: "구글 콘솔 설정 후 구글 연결", time: "10분" },
  { n: 4, icon: "🚀", title: "원고 → 발행", desc: "초안·바로·예약 중 고르기(글감은 🧲 글 수집에서)", time: "매번 1분" },
];

const FAQ = [
  ["연결 확인에서 401이 나와요", "카페24 같은 공유 호스팅이 로그인 정보(Authorization 머리글)를 지우는 경우입니다. 아래 「워드프레스 연결」의 .htaccess 한 줄을 넣고 다시 「연결 확인」을 눌러 주세요."],
  ["구글 연결이 일주일마다 끊겨요", "구글 앱이 「테스트 중」이면 구글 정책상 7일마다 연결이 풀립니다(테스트 사용자 등록만으로는 유지되지 않음). 구글 콘솔 「대상 → 앱 게시」로 프로덕션으로 바꾼 뒤 다시 연결해 주세요(본인 앱이라 「확인되지 않은 앱」 경고는 「고급 → 이동」으로 넘어가면 됩니다)."],
  ["예약한 글을 취소하고 싶어요", "보관함에서 그 원고를 열고 「예약 취소(초안으로)」를 누르면 블로그에서 초안으로 되돌아갑니다."],
  ["결과가 「확인 필요」예요", "보냈지만 응답을 받지 못한 경우입니다. 중복을 막기 위해 자동으로 다시 보내지 않습니다. 블로그 관리 화면에서 글이 있는지 본 뒤 「올라갔어요 / 안 올라갔어요」를 눌러 정리해 주세요."],
  ["원고와 이미지는 얼마나 보관되나요?", "워드프레스 원고와 발행 기록은 직접 지울 때까지 보관합니다. 구글 블로그 미발행 원고는 만든 날부터 30일 뒤 이미지와 함께 지워집니다. 발행된 구글 블로그 글의 원고·이미지·발행 기록은 발행일부터 1년 보관합니다. 예약 시각이 아직 오지 않은 예약 글은 지우지 않습니다. 블로그에 올라간 글 자체는 블로그에 그대로 남습니다."],
  ["이미지가 구글 블로그에서 깨질까 봐 걱정돼요", "구글 블로그는 이미지를 이 프로그램 저장소 주소로 불러옵니다. 실제로 발행된 글의 이미지는 발행일부터 1년 보관합니다. 1년 넘게 이미지를 유지하려면 그 전에 구글 블로그 편집기에서 이미지를 직접 올려 바꿔 주세요. 워드프레스는 발행할 때 내 사이트 미디어 보관함에 복사되므로 상관없습니다."],
  ["예약한 글은 언제 「발행됨」으로 바뀌나요?", "예약 시각이 지나면 하루 한 번 내 블로그 연결로 실제로 올라갔는지 읽어서 확인한 뒤 「발행됨」으로 바꿉니다. 구글 블로그는 확인되기 전까지 미발행 원고의 30일 보관 규칙을 따릅니다. 확인이 안 되면 다시 보내지 않고 다음 날 다시 확인합니다."],
  ["글 수집 글감은 얼마나 보관되나요?", "수집한 글감은 수집일부터 30일 뒤 자동으로 정리됩니다. 「보관」을 눌러도 일괄 삭제에서만 빠질 뿐 30일 규칙은 같습니다. 글감으로 만든 원고는 선택한 블로그의 원고 보관 규칙을 따르고, 원고에는 그때의 출처가 함께 고정돼 남습니다."],
  ["글 수집에서 어떤 키가 필요한가요?", "구글 뉴스·웹 주소·RSS·메모는 Claude 키 하나면 됩니다(글감 정리 1번, 약 1원 안팎). Perplexity 화제 검색은 관리자 공용 Perplexity 키(유료), 유튜브 쇼츠 검색은 관리자 공용 YouTube Data API 키(무료 할당량)가 더 필요합니다." + (SHARED_NOTE ? ` ${SHARED_NOTE}에 이미 넣은 키는 그대로 씁니다.` : "")],
  ["웹 주소를 넣었는데 「본문을 읽지 못했습니다」가 나와요", "로그인이 필요하거나 화면을 스크립트로 그리는 사이트는 읽을 수 없습니다. 기사 1건의 주소로 다시 넣거나, 그 사이트의 RSS 피드(워드프레스는 주소 끝에 /feed)나 구글 뉴스 검색을 써 보세요."],
  ["비용은 얼마나 드나요?", "원고는 관리자 공용 Claude 키로 1편 약 5~400원(모델에 따라), 이미지는 관리자 공용 Gemini 키로 1장 약 50~70원입니다. 워드프레스·구글 블로그 발행 자체는 무료입니다."],
];

function Section({ id, icon, title, children }: { id: string; icon: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="lp-card scroll-mt-24 space-y-3">
      <h2 className="text-xl font-black">{icon} {title}</h2>
      {children}
    </section>
  );
}
const Li = ({ children }: { children: React.ReactNode }) => <li className="ml-5 list-decimal pl-1 text-sm leading-7">{children}</li>;
const Tip = ({ children }: { children: React.ReactNode }) => <p className="rounded-2xl bg-sky-50 px-4 py-3 text-sm">💡 <b>팁</b> — {children}</p>;
const Trap = ({ children }: { children: React.ReactNode }) => <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm">⚠️ <b>함정</b> — {children}</p>;
const Ext = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="lp-btn-ghost text-sm">{children} ↗</a>;

export default function GuidePage() {
  return (
    <div className="space-y-6 [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-2 [&_a:focus-visible]:outline-[color:var(--wp)]">
      <div>
        <span className="inline-block rounded-full bg-blue-100 px-3 py-1 text-xs font-extrabold text-blue-700">📘 비행 교범</span>
        <h1 className="mt-2 text-3xl font-black">연동 & 사용 매뉴얼</h1>
      </div>

      {/* ① 메타 바 */}
      <div className="lp-card flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <b>⏱ 처음 설정 약 15분</b>
        <span>🔗 워드프레스 3단계 · 구글 블로그 4단계</span>
        <span>✅ 매일 조작 0~1번(예약이면 0번)</span>
        <span className="ml-auto flex flex-wrap gap-2">
          <Ext href={KEYS_URL}>{KEYS_LABEL}</Ext>
          <Ext href="https://console.cloud.google.com/apis/library/blogger.googleapis.com">Blogger API 켜기</Ext>
        </span>
      </div>

      {/* ② 히어로 */}
      <div className="lp-pad lp-pad-wp" style={{ background: "linear-gradient(135deg,#2271b1,#ff8a1f)" }}>
        <h2 className="text-2xl font-black">원고 한 번, 두 블로그에 발행</h2>
        <p className="mt-2 text-sm leading-6 opacity-95">주제를 넣으면 구글 검색에 맞춘 원고와 이미지를 만들고, 워드프레스·구글 블로그에 <b>발행 전까지(초안) · 바로 발행 · 예약</b> 중 고른 방식으로 올립니다. 확장 프로그램 없이 블로그의 공식 연결로 올라가고, 예약은 블로그가 직접 실행하므로 PC를 꺼 두어도 됩니다.</p>
      </div>

      {/* ③ 단계 카드 */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s) => (
          <a key={s.n} href={`#step${s.n}`} className="lp-card block hover:ring-2 hover:ring-[color:var(--wp)]">
            <span className="inline-block rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-black text-blue-700">STEP {s.n} · {s.time}</span>
            <p className="mt-2 text-lg font-black">{s.icon} {s.title}</p>
            <p className="text-sm text-[color:var(--muted)]">{s.desc}</p>
          </a>
        ))}
      </div>

      {/* ④ 상세 단계 */}
      <Section id="step1" icon="🔑" title="STEP 1. AI 키 등록(관리자 공용 키)">
        <ol className="space-y-1">
          <Li>원고용 <b>Anthropic(Claude) API 키</b>를 <a className="font-bold text-[color:var(--wp)] underline" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">Anthropic 콘솔</a>에서 만듭니다(결제 수단 등록 필요).</Li>
          <Li>이미지용 <b>Gemini API 키</b>를 <a className="font-bold text-[color:var(--wp)] underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>에서 만듭니다.</Li>
          <Li><a className="font-bold text-[color:var(--wp)] underline" href={KEYS_URL} target="_blank" rel="noreferrer">{KEYS_LABEL}</a>에 두 키를 넣습니다.{SHARED_NOTE && ` 한 번 넣으면 ${SHARED_NOTE}도 그대로 씁니다.`}</Li>
        </ol>
        <Tip>키는 관리자 공용으로 저장되어 모든 자동화 도구와 관리자 계정이 함께 쓰고, 요금은 그 키 계정으로 나갑니다. 「⚙️ AI 키·모델」 화면에서 등록 상태를 볼 수 있습니다.</Tip>
      </Section>

      <Section id="step2" icon="🅦" title="STEP 2. 워드프레스 연결">
        <ol className="space-y-1">
          <Li>워드프레스 관리자(<code>내사이트/wp-admin</code>)에 로그인합니다.</Li>
          <Li>「사용자 → 프로필」 맨 아래 <b>「응용 프로그램 비밀번호」</b>에 이름(예: 블로그 자동화)을 넣고 「새 응용 프로그램 비밀번호 추가」를 누릅니다.</Li>
          <Li>나온 24글자를 복사합니다. <b>창을 닫으면 다시 볼 수 없습니다.</b></Li>
          <Li><Link className="font-bold text-[color:var(--wp)] underline" href="/admin/autokit/wordpress/connect">🔑 API키등록·플랫폼연동</Link>에서 사이트 주소·사용자명(로그인 아이디)·응용 비밀번호를 넣고 「연결 확인」을 누릅니다.</Li>
        </ol>
        <Trap>「응용 비밀번호」는 로그인 비밀번호가 아닙니다. 또 사이트 주소는 <b>https://</b>로 시작해야 합니다.</Trap>
        <Trap>카페24 같은 공유 호스팅은 연결 확인이 401로 실패할 수 있습니다. 사이트 최상위 폴더의 <code>.htaccess</code> 맨 위에 아래 한 줄을 넣어 주세요.</Trap>
        <CodeLine code={HTACCESS} />
      </Section>

      <Section id="step3" icon="🅑" title="STEP 3. 구글 블로그 연결(처음 한 번)">
        <ol className="space-y-1">
          <Li><a className="font-bold text-[color:var(--wp)] underline" href="https://www.blogger.com" target="_blank" rel="noreferrer">blogger.com</a>에 블로그가 없으면 먼저 만듭니다.</Li>
          <Li><a className="font-bold text-[color:var(--wp)] underline" href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">Google Cloud 콘솔</a> 상단에서 프로젝트(유튜브 자동화용 등 기존 프로젝트)를 선택하거나 <b>새 프로젝트</b>를 만듭니다. {MAIN_SITE_URL && <>구글 앱이 아직 없으면 <a className="font-bold text-[color:var(--wp)] underline" href={GOOGLE_APP_GUIDE_URL} target="_blank" rel="noreferrer">📘 내 구글 앱 만들기(공용 매뉴얼)</a>도 함께 참고해 주세요.</>}</Li>
          <Li>같은 프로젝트에서 <a className="font-bold text-[color:var(--wp)] underline" href="https://console.cloud.google.com/apis/library/blogger.googleapis.com" target="_blank" rel="noreferrer">Blogger API v3</a>를 열고 <b>사용(사용 설정)</b> 버튼을 누릅니다.</Li>
          <Li>왼쪽 메뉴 <a className="font-bold text-[color:var(--wp)] underline" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">API 및 서비스 → 사용자 인증 정보</a>에서 <b>OAuth 클라이언트 ID(웹 애플리케이션)</b>를 열고, <b>승인된 리디렉션 URI</b>에 아래 주소를 <b>추가</b>한 뒤 저장합니다(기존 주소는 지우지 않음).</Li>
        </ol>
        <CodeLine code={REDIRECT} />
        <ol className="space-y-1" start={5}>
          <Li>Client ID·Secret을 아직 안 넣었다면 <a className="font-bold text-[color:var(--wp)] underline" href={KEYS_URL} target="_blank" rel="noreferrer">{KEYS_LABEL}</a>에 넣습니다.</Li>
          <Li><Link className="font-bold text-[color:var(--wp)] underline" href="/admin/autokit/wordpress/connect">🔑 API키등록·플랫폼연동</Link>에서 「구글 연결」 → 동의 화면에서 <b>블로그 권한에 체크</b> → 돌아오면 내 블로그를 고릅니다.</Li>
        </ol>

        <div id="blogger-api-key" className="scroll-mt-24 space-y-2 rounded-2xl bg-[color:var(--surface-soft)] p-4 text-sm">
          <p className="font-black">🔑 구글 블로거(Blogger·Blogspot) API 키 생성 방법</p>
          <p className="leading-6 text-[color:var(--muted)]">
            구글 블로거(Blogger·Blogspot) API 키는{" "}
            <a className="font-bold text-[color:var(--wp)] underline" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Google Cloud 사용자 인증 정보 페이지</a>
            에서 생성합니다(<a className="font-bold text-[color:var(--wp)] underline" href="https://docs.cloud.google.com" target="_blank" rel="noreferrer">docs.cloud.google.com</a> 기준).
          </p>
          <ol className="space-y-1">
            <Li><a className="font-bold text-[color:var(--wp)] underline" href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">Google Cloud 콘솔</a> 상단의 프로젝트 선택 메뉴에서 기존 프로젝트를 선택하거나 <b>새 프로젝트</b>를 만듭니다.</Li>
            <Li>같은 프로젝트에서 <a className="font-bold text-[color:var(--wp)] underline" href="https://console.cloud.google.com/apis/library/blogger.googleapis.com" target="_blank" rel="noreferrer">Blogger API v3</a>를 열고 <b>사용 설정(사용)</b> 버튼을 누릅니다.</Li>
            <Li>왼쪽 메뉴 <a className="font-bold text-[color:var(--wp)] underline" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">API 및 서비스 → 사용자 인증 정보</a>로 이동해 상단의 <b>「+ 사용자 인증 정보 만들기」 → 「API 키」</b>를 선택합니다.</Li>
            <Li>생성된 키 설정(키 수정)의 <b>API 제한사항 → 키 제한</b>에서 <b>Blogger API v3</b>를 선택하고 저장(생성)합니다. <i>(권한을 Blogger API v3로만 제한해 두면 다른 Google Cloud API 오남용을 막을 수 있습니다.)</i></Li>
          </ol>
          <p className="text-xs leading-5 text-[color:var(--muted)]">
            ※ <b>API 키</b>는 공개 블로그 정보 조회 등에 쓰이며, 이 프로그램에서 <b>초안 저장·바로 발행·예약 발행</b>을 실행하려면 위 STEP 3의 <b>OAuth 클라이언트 ID·Secret</b>을 <a className="font-bold text-[color:var(--wp)] underline" href={KEYS_URL} target="_blank" rel="noreferrer">{KEYS_LABEL}</a>에 넣고 구글 연결을 함께 완료해야 합니다.
          </p>
        </div>

        <Trap>구글 앱이 「테스트 중」이면 <b>7일마다 연결이 끊깁니다</b>(테스트 사용자 등록만으로는 유지되지 않습니다). 구글 콘솔 「대상 → 앱 게시」로 프로덕션으로 바꾼 뒤 다시 연결해 주세요.</Trap>
        <Tip>주소 반영에는 몇 분 걸릴 수 있습니다. 「redirect_uri_mismatch」가 나오면 주소를 한 글자도 다르지 않게 넣었는지 확인하고 5분 뒤 다시 눌러 주세요.</Tip>
      </Section>

      <Section id="step4" icon="🚀" title="STEP 4. 원고 만들기 → 발행">
        <ol className="space-y-1">
          <Li><Link className="font-bold text-[color:var(--wp)] underline" href="/admin/autokit/wordpress/write">✍️ 원고 만들기</Link>에서 주제·키워드(참고 주소·메모는 선택)를 넣고 블로그·언어·분량·AI 모델을 고릅니다.</Li>
          <Li>편집 화면에서 제목·요약 설명·주소 이름·태그를 확인하고, 오른쪽 「🖼 이미지」에서 장면 기획 → 만들기를 누릅니다.</Li>
          <Li>「🚀 발행」에서 <b>발행 전까지(초안) · 바로 발행 · 예약</b> 중 하나를 골라 보냅니다.</Li>
          <Li>결과는 편집 화면과 <Link className="font-bold text-[color:var(--wp)] underline" href="/admin/autokit/wordpress/posts">📚 보관함</Link>에 남습니다(글 주소·예약 시각·실패 사유).</Li>
        </ol>
        <Trap>구글 블로그 예약 날짜는 <b>원고 보관 만료(만든 날부터 30일) 하루 전까지</b>만 고를 수 있습니다. 발행되지 않은 원고의 이미지는 30일 뒤 지워지므로, 그보다 늦게 공개되면 글의 이미지가 깨지기 때문입니다.</Trap>
        <Tip>워드프레스는 직접 삭제 방식으로 보관합니다. 구글 블로그는 미발행 원고를 30일, 발행된 원고·이미지·발행 기록을 발행일부터 1년 보관합니다. 자세한 내용은 아래 FAQ를 봐 주세요.</Tip>
        <Tip>「발행 전까지」를 고르면 블로그에 초안으로만 저장되고, 마지막 발행 버튼은 블로그에서 직접 누릅니다. 처음 몇 번은 이 방식으로 모양을 확인해 보세요.</Tip>
      </Section>

      <Section id="collector" icon="🧲" title="(선택) 글 수집 → 글감으로 원고 만들기">
        <ol className="space-y-1">
          <Li><Link className="font-bold text-[color:var(--wp)] underline" href="/admin/autokit/wordpress/collector">🧲 글 수집</Link>에서 저장할 분류(또는 AI 자동 판정)와 글감 언어(한국어·English 블로그용)를 고릅니다.</Li>
          <Li>가져올 곳을 고릅니다 — <b>📰 구글 뉴스 화제</b>(분야 버튼·국내/해외·검색어, 키 불필요) · <b>🌐 웹 페이지 주소</b> · <b>📡 RSS 피드</b> · <b>⚡ Perplexity 화제 검색</b> · <b>🎬 유튜브 쇼츠</b> · <b>📝 메모·파일</b>.</Li>
          <Li>관리자 공용 Claude 키로 제목·요약·검색 키워드·관점이 정리된 글감이 보관함에 저장됩니다. 「🔎 수집 원문·출처 확인」에서 근거를 확인합니다.</Li>
          <Li>마음에 드는 글감의 <b>「✍️ 이 글감으로 원고 만들기」</b>를 누르면 원고 만들기 화면에 주제·키워드가 채워지고, 수집 원문이 사실 근거로 함께 들어갑니다. 만들고 나면 그 글감은 「사용 완료」가 됩니다.</Li>
        </ol>
        <Tip>Perplexity 검색 방식(지금 방식·검색만·검색+모델)은 「⚙️ AI 키·모델」 화면의 Perplexity 줄에서 바꿉니다. 고른 값은 이 브라우저에만 기억됩니다.</Tip>
        <Trap>수집 자료가 원고의 모든 주장을 입증하지는 않습니다. 수치·날짜·가격은 발행 전에 출처에서 한 번 더 확인해 주세요.</Trap>
        <div id="collector-keys" className="scroll-mt-24 space-y-2 rounded-2xl bg-[color:var(--surface-soft)] p-4 text-sm">
          <p className="font-black">🔑 글 수집용 선택 키 발급</p>
          <p><b>Perplexity</b> — <a className="font-bold text-[color:var(--wp)] underline" href="https://www.perplexity.ai/settings/api" target="_blank" rel="noreferrer">Perplexity API 설정</a>에서 결제 수단을 넣고 「API 키 만들기」 → <code>pplx-</code>로 시작하는 키를 <a className="font-bold text-[color:var(--wp)] underline" href={KEYS_URL} target="_blank" rel="noreferrer">{KEYS_LABEL}</a>의 Perplexity 칸에 넣습니다.</p>
          <p><b>YouTube Data API v3</b> — <a className="font-bold text-[color:var(--wp)] underline" href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">구글 클라우드 콘솔</a>에서 「YouTube Data API v3」를 사용으로 켜고 「사용자 인증 정보 → API 키 만들기」 → {KEYS_LABEL}의 YouTube 칸에 넣습니다(하루 무료 할당량 10,000유닛, 쇼츠 검색 1번 약 100유닛).</p>
        </div>
      </Section>

      {/* ⑧ FAQ */}
      <section className="space-y-2">
        <h2 className="text-xl font-black">자주 묻는 질문</h2>
        {FAQ.map(([q, a]) => (
          <details key={q} className="lp-card">
            <summary className="cursor-pointer font-black">Q. {q}</summary>
            <p className="mt-2 text-sm leading-6 text-[color:var(--muted)]">{a}</p>
          </details>
        ))}
      </section>
    </div>
  );
}
