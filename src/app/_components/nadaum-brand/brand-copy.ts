/**
 * NADAUM-BRAND-FRONT-01 공개 홍보 화면 문구.
 * 기준: Design/nadaum-ui-20261123/2026-11-23-나다움브랜드-홍보홈페이지-최종기획및Claude인수인계서.docx(단일 기준) 3·4절 그대로,
 * 배치·색은 AGY NADAUM-BRAND-UI-SPEC-01. 실적·가격·연락처·포트폴리오는 지어내지 않는다(8절 미확정은 준비 상태로).
 */

export const BRAND_META = {
  title: "나다움브랜드 | 홈페이지·상세페이지·AI 영상 제작",
  description: "나다움을 발견하고 가능성을 넓히는 AI 크리에이티브 파트너. 홈페이지, 상세페이지, 쇼츠·릴스, 로고, 이미지 제작을 상담하세요.",
} as const;

/** 검색 서비스 소유 확인 값(홈에 그대로 공개되는 값). 지우면 소유 확인이 풀린다 */
export const SITE_VERIFICATION = { google: "GP47EuAy9kMerFweDznCxImPXXiLdZAn_nu0NWSeuzg" } as const;

/** 버튼 이름(4절): 상담 진입은 '상담하기' 하나, 포트폴리오는 '작업물 보기', 제출은 '상담 신청 완료하기'(헤더 로그인·가입은 AUTH_NAV) */
export const CTA = {
  contact: "상담하기",
  works: "작업물 보기",
  submit: "상담 신청 완료하기",
} as const;

/** MAIN-CINEMA-V3: 서비스 구획이 카드 레일(#works)로 합쳐져 작업물·컬렉션·자주 묻는 질문으로 이동(문구 AGY 확인 대상) */
export const NAV = [
  { href: "#works", label: "작업물" },
  { href: "#collection", label: "컬렉션" },
  { href: "#faq", label: "자주 묻는 질문" },
] as const;

/** 고객 진행 조회(/progress). 주 메뉴에서 작업물 묶음과 로그인·가입 사이, 모바일 메뉴 포함(AGY msg_99c9e499fdd0 확정) */
export const PROGRESS_NAV = { href: "/progress", label: "진행 조회" } as const;

/** 로그인 화면에서 로그인과 회원가입을 선택한다. */
export const AUTH_NAV = { href: "/login", label: "로그인·가입" } as const;

export const HERO = {
  eyebrow: "AI CREATIVE PARTNER",
  /** PC 2줄 중심(줄바꿈 위치) */
  titleLines: ["나다움을 발견하고,", "가능성을 넓히다."],
  desc: "홈페이지·상세페이지·AI 영상 제작까지. 브랜드의 시작과 성장을 하나로 연결합니다.",
  /** v3 1안 히어로 오른쪽 위 배지 */
  badge: "AI ATELIER · 01",
} as const;

/** v3 1안 에디토리얼 디바이더 바(MAIN-CINEMA-V3-HANDOFF 3절 3) */
export const EDITORIAL = {
  left: "BEYOND THE ORDINARY.",
  mid: "WEBSITE · DETAIL · LOGO · IMAGE · SNS · MUSIC · VIDEO",
  right: "CURATED BY NADAUM",
} as const;

/** 상담 폼 서비스 10종(3절 SECTION 07 7종 + CLIENT-PROGRESS-01 프로그램·앱·음악, 세 이름은 AGY 확인 대상). 계약 PUBLIC_INQUIRY_SERVICES 와 같다 */
export const SERVICE_OPTIONS = ["홈페이지 제작", "상세페이지 제작", "쇼츠·릴스 영상", "로고 제작", "광고·상품 이미지", "SNS 콘텐츠", "프로그램 개발", "앱 개발", "음악 제작", "기타"] as const;
export type ServiceOption = (typeof SERVICE_OPTIONS)[number];



/**
 * 작업물(3절 SECTION 04): 공개 허락된 실제 사례가 아직 없으므로(8절 미확정) 세 칸 모두 '프로젝트 준비 중'.
 * 프로젝트명·고객사·수치는 만들지 않는다. 사례가 확정되면 status 'published'·'concept' 로 바꾼다.
 */
export type WorkStatus = "preparing" | "concept" | "published";
export const WORK_STATUS_LABEL: Record<WorkStatus, string> = {
  preparing: "프로젝트 준비 중",
  concept: "콘셉트 시안",
  published: "납품 사례",
};
export const WORKS = {
  eyebrow: "SELECTED WORKS / FULL SERVICES",
  title: "지금 만나는 나다움 오리지널",
  desc: "홈페이지·상세페이지·로고부터 AI 이미지·SNS·음악·영상까지 한 번에.",
  collectionLink: "AI 비주얼 & 사운드 컬렉션",
  items: [
    { type: "홈페이지 제작", status: "preparing" },
    { type: "상세페이지 제작", status: "preparing" },
    { type: "AI 영상·비주얼", status: "preparing" },
  ] satisfies { type: string; status: WorkStatus }[],
} as const;


/**
 * v3 1안 하단 컬렉션 밴드(MAIN-CINEMA-V3-HANDOFF 3절 5). 상담 진입 단추 이름은 '상담하기' 하나(CTA.contact) 규칙을 따른다.
 * 커버는 자체 제작 AI 아트(사례·실적 아님)
 */
export const COLLECTION = {
  eyebrow: "SOUND MEETS VISION",
  title: "AI 비주얼 · 사운드 컬렉션",
  desc: "한 장의 럭셔리 아트워크, 한 줄의 시그니처 사운드, 무한한 브랜드 가능성.",
  covers: [
    { src: "/brand/nadaum/cinema/col-1-orchid.jpg", kicker: "AI IMAGE ART", name: "CHROME ORCHID", alt: "검은 수면 위 크롬·바이올렛 오키드 조형물" },
    { src: "/brand/nadaum/cinema/col-2-jellyfish.jpg", kicker: "MUSIC COVER · BGM", name: "COSMIC PULSE", alt: "우주 속에서 빛나는 크리스털 해파리" },
    { src: "/brand/nadaum/cinema/hero-2-emerald-prism.jpg", kicker: "SPATIAL VISUAL", name: "EMERALD PRISM", alt: "에메랄드 크리스털과 빛줄기로 만든 공간 홀로그램" },
  ],
} as const;

export const FAQ = {
  title: "자주 묻는 질문",
  items: [
    { q: "홈페이지를 처음 만들어도 의뢰할 수 있나요?", a: "네. 사업 소개와 원하는 방향부터 함께 정리할 수 있습니다." },
    { q: "상세페이지와 로고를 함께 의뢰할 수 있나요?", a: "네. 상담 화면에서 필요한 서비스를 여러 개 선택할 수 있습니다." },
    { q: "사진과 문구가 준비되지 않았다면요?", a: "현재 자료를 먼저 확인한 뒤 필요한 내용과 별도 제작 범위를 안내합니다." },
    { q: "쇼츠·릴스 영상이나 이미지 제작도 가능한가요?", a: "네. 영상의 목적, 길이, 채널 및 이미지 활용 용도에 따라 제작 범위를 상담합니다." },
    { q: "제작 비용과 일정은 어떻게 결정되나요?", a: "제작 종류, 페이지 수, 자료 준비 정도, 수정 범위 등을 확인한 후 개별 안내합니다." },
  ],
} as const;

/**
 * 공개 상담 개인정보 보유·이용 기간(고지 문구 전체). 바꾸면 Backend 동의 판 번호도 함께 올린다.
 * 2026-11-24 주인님 결정: 계속 보관하고 관리자가 필요할 때 건별 삭제(AGY INQUIRY-ADMIN-DELETE-SPEC-01, 동의 판 privacy-v2-20261124)
 */
export const PRIVACY_RETENTION =
  "상담 이력 관리 및 관리자 삭제 시까지 보관 (이용자 삭제 요청 시 지체 없이 파기, 관계 법령에 따라 보존이 필요한 경우 해당 기간 보관)";

export const CONTACT = {
  eyebrow: "START A PROJECT",
  title: "당신의 브랜드, 다음 장면은 무엇인가요?",
  desc: "필요한 작업을 선택하고 간단히 남겨주세요. 브랜드에 맞는 제작 방향을 함께 살펴보겠습니다.",
  labels: {
    company: "업체명 (필수)",
    name: "담당자 이름 (필수)",
    phone: "연락처 (필수)",
    url: "참고 URL (선택)",
    services: "제작 희망 서비스 (필수 · 복수 선택)",
    other: "기타 희망 서비스 입력",
    message: "간단한 요청 내용 (필수)",
    more: "희망 일정 · 예산 (선택)",
    timeline: "희망 일정 (선택)",
    budget: "예산 (선택)",
    consent: "개인정보 수집·이용에 동의합니다 (필수)",
  },
  placeholders: {
    company: "예: 스튜디오 나다움",
    name: "성함",
    phone: "010-0000-0000",
    url: "https://",
    other: "필요한 제작 내용을 한 줄로 적어주세요",
    message: "브랜드 소개나 원하시는 방향을 편하게 적어주세요.",
  },
  /** 실제 서버 저장 성공 이후에만 표시(3절) */
  success: "신청이 접수되었습니다. 남겨주신 내용을 확인하고 연락드리겠습니다.",
  /** 접수 번호(Backend refCode, 예: ND-261123-3F2A1C) 앞 이름 — Backend 계약 3-1 권고 */
  refLabel: "접수 번호:",
  /** 접수 완료 뒤 진행 조회로 가는 링크(CLIENT-PROGRESS-01, AGY 확인 대상) */
  progressLink: "진행 상황 보기",
  /** 서버 저장 실패: 입력 보존 + 재시도 안내(3절) */
  failure: "신청을 보내지 못했습니다. 입력하신 내용은 그대로 남아 있으니 잠시 후 다시 시도해 주세요.",
  /** 접수 서버가 아직 연결되지 않은 미리보기(가짜 성공 금지, 5절 '테스트용 모드는 명시적으로 구분') — 문구 AGY 확인 대상 */
  notConnected: "미리보기 화면입니다. 상담 접수 서버가 아직 연결되지 않아 신청은 전송되지 않았습니다. 입력하신 내용은 그대로 남아 있습니다.",
  errorSummary: "입력 내용을 확인해 주세요.",
  /**
   * 관리자가 접수를 끈 경우(ADMIN-BATCH1 ⑤). 안내는 관리자가 넣은 문구가 먼저이고, 없을 때만 아래 기본 문구.
   * pausedDefault 는 서버 거절 문구(public-inquiries MSG.closed)와 같다. pausedNoContact·전화·이메일 이름표는 AGY 확인 대상
   */
  pausedDefault: "지금은 온라인 상담 접수를 잠시 쉬고 있습니다. 안내된 연락처로 문의해 주세요.",
  pausedNoContact: "지금은 온라인 상담 접수를 잠시 쉬고 있습니다. 잠시 후 다시 찾아 주세요.",
  pausedPhone: "전화",
  /** 접수 상태를 읽는 동안(입력 칸 없음 — 폼이 바뀌며 입력이 사라지지 않게, QA-ADMIN-BATCH1 O1). 다른 화면의 '…불러오는 중…' 방식 */
  loading: "상담 신청서를 불러오는 중…",
  pausedEmail: "이메일",
  /** 개인정보 보호법 제15조 제2항 고지 4요소(AGY PRIVACY-CONSENT-SPEC-01 1절). 동의 칸 바로 아래 늘 펼쳐 보인다 */
  privacy: [
    { term: "수집·이용 목적", desc: "프로젝트 상담 확인, 견적 안내, 회신 연락 및 진행 상황 안내" },
    { term: "수집 항목", desc: "(필수) 업체명, 담당자 이름, 연락처, 요청 서비스, 요청 내용 / (선택) 참고 URL, 희망 일정, 예상 예산" },
    { term: "보유·이용 기간", desc: PRIVACY_RETENTION },
    { term: "동의 거부 권리 및 불이익", desc: "개인정보 수집·이용 동의를 거부할 수 있으며, 거부 시 상담 신청 접수가 제한됩니다." },
  ],
} as const;

/** 푸터 보조 링크 '업무실 로그인'(/login) 노출 여부. 숨기려면 false 한 줄(AGY PRIVACY-CONSENT-SPEC-01 2절) */
export const SHOW_FOOTER_WORKSPACE_LOGIN = true;

/**
 * 검색 노출 A안 2단계(AGY 공용 지침 v3.0 공지 msg_02f75daa367a, 주인님 승인 2026-11-24 10:47).
 * 2단계 켬(SEARCH-OPEN-02, 주인님 2027-01-01 「검색에 바로 나오게 해」): 실제 사례 1건 조건은 주인님 결정으로 풀었다.
 * 공개 첫 화면(/)만 검색에 노출된다. 로그인·업무실·관리자 화면은 계속 루트 noindex. 다시 끄려면 false 한 줄.
 */
export const BRAND_INDEXABLE = true;
/** 대표 전화번호 자리 표시(이 글자가 남아 있으면 아직 번호를 정하지 않은 것) */
export const PHONE_PLACEHOLDER = "[전화번호 직접 입력 예정]";
/**
 * 대표 전화 기본값(BRAND-PHONE-01, 주인님 2026-12-01 「010-8927-7081로 등록」).
 * 관리자 설정에 대표 전화가 저장되면 공개 홈은 그 값을 쓰고, 없거나 비어 있으면 이 값을 쓴다.
 */
export const BRAND_PHONE = "010-8927-7081";

/**
 * 고객 진행 조회 화면(/progress, CLIENT-PROGRESS-FRONT-01). 모든 문구는 AGY 확인 대상.
 * 오류 안내는 서버 문구(features/client-progress/server.ts LOOKUP_MSG)를 그대로 쓴다.
 */
export const PROGRESS = {
  metaTitle: "진행 상황 보기 | NADAUM BRAND",
  eyebrow: "PROGRESS",
  title: "진행 상황 보기",
  desc: "상담 신청 때 받은 접수번호와 연락처 뒤 4자리를 넣으면, 신청하신 작업이 지금 어느 단계인지 볼 수 있습니다.",
  labels: { ref: "접수번호", last4: "연락처 뒤 4자리" },
  placeholders: { ref: "ND-000000-XXXXXX", last4: "0000" },
  hints: { ref: "상담 신청 완료 화면에 나온 번호입니다." },
  errors: { ref: "접수번호를 ND-000000-XXXXXX 모양으로 넣어 주세요.", last4: "연락처 뒤 4자리를 숫자로 넣어 주세요." },
  submit: "조회하기",
  pending: "조회하는 중…",
  resultTitle: (company: string) => `${company} 진행 상황`,
  receivedAt: "신청일",
  empty: "아직 준비 중인 작업이 없습니다. 상담이 진행되면 이곳에 작업별 단계가 보입니다.",
  stepsLabel: "진행 단계",
  stopped: "진행 종료",
  updatesTitle: "작업 소식",
  itemsTitle: "자료",
  docsTitle: "보내 주실 자료",
  attached: "함께 보는 자료",
  fileReady: "파일",
  fileLater: "(파일 받기는 준비 중입니다)",
  /** P5 파일 받기 단추(AGY: fileLater 를 받기 링크로 교체). 단추 글자 = download + 파일 이름 */
  download: "내려받기",
  downloading: "받기 링크를 만드는 중…",
  downloadFailed: "파일을 받지 못했습니다. 잠시 후 다시 시도해 주세요.",
  openLink: "열기",
  newWindow: "(새 창)",
  backHome: "나다움 첫 화면",
  /** 1안(글래스 타임라인 카드, 주인님 12-01 13:10 확정) 추가 문구 — AGY 확인 대상 */
  lockHint: "보안을 위해 10분 안에 5번 틀리면 잠시 조회가 막힙니다.",
  counts: { total: "전체", active: "진행 중", completed: "완료", stopped: "진행 종료", unit: "건" },
  lastUpdated: "마지막 갱신",
  updatesEmpty: "아직 공개된 작업 소식이 없습니다.",
  docsEmpty: "요청드린 자료가 없습니다.",
  stepsEmptyDate: "—",
} as const;

export const FOOTER = {
  name: "NADAUM BRAND",
  /** 대표 전화(BRAND-PHONE-01). 화면은 phoneLabel + 전화 걸기 링크로 그린다. phone 은 기본값 전체 글자(시험·검색 노출 조건 확인용) */
  phoneLabel: "전화",
  phone: `전화: ${BRAND_PHONE}`,
  copyright: "© NADAUM BRAND",
  login: "업무실 로그인",
  /** 고객 진행 조회(CLIENT-PROGRESS-01). 메뉴 위치는 AGY P3 시안에서 확정 */
  progress: "진행 상황 보기",
  progressHref: "/progress",
  loginHref: "/login",
} as const;
