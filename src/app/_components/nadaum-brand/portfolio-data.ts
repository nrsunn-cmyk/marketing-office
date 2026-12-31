import { SERVICE_OPTIONS, type ServiceOption } from "./brand-copy";
import type { PublicCase } from "@/features/showcase/contract";

/**
 * #works 사례 데이터 계약(AGY PORTFOLIO-WORKS-SPEC-01 4절 → MAIN-CINEMA-V3-HANDOFF 3절 4).
 * - 공개 허락을 받은 실제 사례(verified)와 자체 제작 콘셉트 시안(concept)만 넣는다. 지어낸 실적·별점·가격·고객사 금지
 * - 가상 업체를 가정한 예시는 concept 으로만 넣고, 가상임을 글에 밝힌다(SEARCH-OPEN-02)
 * - 비어 있으면 화면은 '프로젝트 준비 중' 세 칸을 그대로 보여 준다
 */
export type PortfolioCategory = "website" | "detail" | "logo" | "image" | "sns" | "video" | "music";

export type PortfolioItem = {
  id: string;
  kind: "verified" | "concept";
  category: PortfolioCategory;
  categoryLabel: string;
  /** 카드 아바타 이니셜(장식, 화면 읽기에서 뺀다) */
  initials: string;
  title: string;
  /** 카드 아래 한 줄(작업 이름) */
  tagline: string;
  /** 상세 설명 */
  summary: string;
  /** public 아래 사진 경로(/brand/nadaum/…, 16:10). 실제 사례 사진은 /brand/nadaum/works/<id>.webp */
  thumbnailSrc: string;
  thumbnailAlt: string;
  /** 고객 업종(공개 동의 범위). 예: "B2B 제조" */
  industry?: string;
  /** 제작 기간(실제 값만) */
  period?: string;
  /** 산출물·제작 범위. 예: ["반응형 홈페이지", "상담 폼 연동"] */
  deliverables?: string[];
  /** https:// 만 허용(그 밖이면 링크를 그리지 않는다) */
  liveUrl?: string;
  /** '이 서비스로 상담하기' 때 #contact 폼에서 미리 고를 서비스(폼 항목 이름 그대로, PUBLIC_INQUIRY_SERVICES 10종) */
  presetServices: ServiceOption[];
  /** 폼에 같은 항목이 없는 서비스(AI 음악)는 '기타'를 고르고 그 한 줄 칸에 미리 적을 글자 */
  presetOther?: string;
  /** 실제 사례 상세 주소(/works/<slug>). 콘셉트는 없음 */
  href?: string;
};

const IMG = "/brand/nadaum/cinema";

/**
 * 사례 목록. MAIN-CINEMA-V3-FRONT-01: 주인님 확정 v3 1안 카드 레일 7종(AGY cinema-3concepts-v3.html 그대로).
 * 모두 자체 제작 콘셉트 시안(kind 'concept'·liveUrl 없음) → hasVerifiedWorks 는 계속 false
 */
export const PORTFOLIO_ITEMS: readonly PortfolioItem[] = [
  {
    id: "website-aether-pavilion",
    kind: "concept",
    category: "website",
    categoryLabel: "홈페이지 제작",
    initials: "WEB",
    title: "AETHER PAVILION",
    tagline: "Nadaum Web · 최첨단 럭셔리 브랜드 웹",
    summary: "미래형 건축 미학과 초고속 반응형 UI로 설계한 럭셔리 브랜드 홈페이지 시안입니다.",
    thumbnailSrc: `${IMG}/v3-3-pavilion.jpg`,
    thumbnailAlt: "검은 수면 위 글래스 파빌리온과 은빛 전기 세단(홈페이지 제작 콘셉트 시안)",
    presetServices: ["홈페이지 제작"],
  },
  {
    id: "video-violet-hologram",
    kind: "concept",
    category: "video",
    categoryLabel: "쇼츠·릴스 영상",
    initials: "VID",
    title: "VIOLET HOLOGRAM",
    tagline: "Nadaum Film · AI 시네마틱 브랜드 필름",
    summary: "홀로그래픽 AI 연출과 35mm 시네마틱 색감을 결합한 브랜드 쇼츠·릴스 필름 시안입니다.",
    thumbnailSrc: `${IMG}/v3-1-violet-atelier.jpg`,
    thumbnailAlt: "바이올렛 홀로그램이 비치는 AI 아틀리에의 디렉터(쇼츠·릴스 영상 콘셉트 시안)",
    presetServices: ["쇼츠·릴스 영상"],
  },
  {
    id: "logo-solaris-monogram",
    kind: "concept",
    category: "logo",
    categoryLabel: "로고 제작",
    initials: "LOG",
    title: "SOLARIS MONOGRAM",
    tagline: "Nadaum Identity · 3D 크롬·골드 심벌",
    summary: "3D 리퀴드 골드·크롬 조형 언어로 브랜드의 상징을 조각하는 로고·아이덴티티 시안입니다.",
    thumbnailSrc: `${IMG}/hero-1-solaris-gold.jpg`,
    thumbnailAlt: "리퀴드 골드와 프리즘으로 만든 입체 심벌(로고 제작 콘셉트 시안)",
    presetServices: ["로고 제작"],
  },
  {
    id: "image-quantum-gallery",
    kind: "concept",
    category: "image",
    categoryLabel: "광고·상품 이미지",
    initials: "IMG",
    title: "QUANTUM GALLERY",
    tagline: "Nadaum Visual · 하이엔드 캠페인 키비주얼",
    summary: "실사 촬영 이상의 압도적 럭셔리 스케일을 구현한 AI 광고·상품 키비주얼 시안입니다.",
    thumbnailSrc: `${IMG}/v3-2-quantum.jpg`,
    thumbnailAlt: "검은 대리석 갤러리에 떠 있는 금빛 조형물(광고·상품 이미지 콘셉트 시안)",
    presetServices: ["광고·상품 이미지"],
  },
  {
    id: "detail-atelier-serum",
    kind: "concept",
    category: "detail",
    categoryLabel: "상세페이지 제작",
    initials: "DTL",
    title: "ATELIER SERUM",
    tagline: "Nadaum Commerce · 프리미엄 전환형 상세",
    summary: "120mm 매크로 광원 연출과 구매 전환 스토리텔링을 담은 프리미엄 상세페이지 시안입니다.",
    thumbnailSrc: "/brand/nadaum/luxury/work-detail.png",
    thumbnailAlt: "세럼 병을 가까이 찍은 매크로 사진(상세페이지 제작 콘셉트 시안)",
    presetServices: ["상세페이지 제작"],
  },
  {
    id: "sns-nova-campaign",
    kind: "concept",
    category: "sns",
    categoryLabel: "SNS 콘텐츠",
    initials: "SNS",
    title: "NOVA CAMPAIGN",
    tagline: "Nadaum Social · 인스타그램·릴스 시리즈",
    summary: "피드와 릴스에서 단번에 시선을 고정시키는 강렬한 럭셔리 SNS 캠페인 시리즈 시안입니다.",
    thumbnailSrc: `${IMG}/hero-3-imperial-ruby.jpg`,
    thumbnailAlt: "루비빛 크리스털 코어가 빛나는 캠페인 비주얼(SNS 콘텐츠 콘셉트 시안)",
    presetServices: ["SNS 콘텐츠"],
  },
  {
    id: "music-sonic-horizon",
    kind: "concept",
    category: "music",
    categoryLabel: "AI 음악 · 사운드",
    initials: "MUS",
    title: "SONIC HORIZON",
    tagline: "Nadaum Sound · 브랜드 BGM·사운드 로고",
    summary: "브랜드 필름과 매장을 위한 맞춤형 AI 오리지널 BGM 및 시그니처 사운드 디자인 시안입니다.",
    thumbnailSrc: `${IMG}/card-music.jpg`,
    thumbnailAlt: "검은 사운드 콘솔 위에 뜬 홀로그램 음파(AI 음악 콘셉트 시안)",
    // CLIENT-PROGRESS-01: 상담 폼에 '음악 제작'이 생겨 그 항목을 고른다(전에는 '기타' + 'AI 음악')
    presetServices: ["음악 제작"],
  },
  {
    // SEARCH-OPEN-02(주인님 2027-01-01 「사례 1건은 임의 데이터를 만들어서」): 실제 고객이 아니므로 concept 이고 가상임을 밝힌다
    id: "website-damdam-space",
    kind: "concept",
    category: "website",
    categoryLabel: "홈페이지 제작",
    initials: "WEB",
    title: "DAMDAM SPACE",
    tagline: "Nadaum Web · 인테리어 스튜디오 홈페이지(가상 업체)",
    summary: "가상의 인테리어 스튜디오 「담담 스페이스」를 가정해 만든 예시입니다. 시공 사진을 먼저 보여 주고 상담 신청으로 이어지는 홈페이지 구성을 담았습니다.",
    thumbnailSrc: "/brand/nadaum/luxury/work-website.png",
    thumbnailAlt: "나무 책상 위 노트북에 띄운 인테리어 스튜디오 홈페이지(가상 업체 콘셉트 시안)",
    industry: "인테리어(가상 업체)",
    deliverables: ["반응형 홈페이지", "시공 사진 갤러리", "상담 신청 폼"],
    presetServices: ["홈페이지 제작"],
  },
];

/** 화면 문구 — AGY PORTFOLIO-WORKS-SPEC-01 + MAIN-CINEMA-V3 시안 */
export const PORTFOLIO_COPY = {
  kind: { verified: "실제 사례", concept: "콘셉트 시안" },
  filtersLabel: "작업물 분류",
  filters: [
    { key: "all", label: "전체" },
    { key: "website", label: "홈페이지 제작" },
    { key: "detail", label: "상세페이지" },
    { key: "logo", label: "로고 제작" },
    { key: "image", label: "광고·상품 이미지" },
    { key: "sns", label: "SNS 콘텐츠" },
    { key: "video", label: "쇼츠·릴스 영상" },
    { key: "music", label: "AI 음악" },
  ],
  listLabel: "작업물 목록",
  prev: "이전 작품",
  next: "다음 작품",
  close: "닫기",
  industry: "고객 업종",
  deliverables: "제작 범위",
  period: "제작 기간",
  live: "새 창으로 사이트 보기 ↗",
  detail: "사례 자세히 보기",
  cta: "이 서비스로 상담하기",
} as const;

export type PortfolioFilter = "all" | PortfolioCategory;

/** 분류 칩은 사례가 4건 이상일 때만(1~3건이면 숨김, 명세 2절 가) */
export const FILTER_MIN_ITEMS = 4;
export const showFilters = (items: readonly PortfolioItem[]) => items.length >= FILTER_MIN_ITEMS;

export const filterItems = (items: readonly PortfolioItem[], f: PortfolioFilter) => (f === "all" ? [...items] : items.filter((i) => i.category === f));

/** 외부 링크는 https 주소만 쓴다(javascript:·http: 등은 버림) */
export function safeLiveUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** 공개 허락을 받은 실제 사례가 1건 이상인지(콘셉트 시안은 세지 않는다) */
export const hasVerifiedWorks = (items: readonly PortfolioItem[]) => items.some((i) => i.kind === "verified");

/** 분류별 카드 글자(콘셉트 7종과 같은 이름) */
export const CATEGORY_CARD: Record<PortfolioCategory, { label: string; initials: string }> = {
  website: { label: "홈페이지 제작", initials: "WEB" },
  detail: { label: "상세페이지 제작", initials: "DTL" },
  logo: { label: "로고 제작", initials: "LOG" },
  image: { label: "광고·상품 이미지", initials: "IMG" },
  sns: { label: "SNS 콘텐츠", initials: "SNS" },
  video: { label: "쇼츠·릴스 영상", initials: "VID" },
  music: { label: "AI 음악 · 사운드", initials: "MUS" },
};

const isService = (v: string): v is ServiceOption => (SERVICE_OPTIONS as readonly string[]).includes(v);

/**
 * FLOW-B-FE-01: DB 공개 사례(공개 + 유효 동의만 오는 public_list_cases 결과) → 레일 카드.
 * 표지 사진이 없으면 카드로 그리지 않는다(사진 없는 실제 사례 카드는 만들지 않음).
 */
export function caseToPortfolioItem(c: PublicCase): PortfolioItem | null {
  if (!c.coverUrl) return null;
  const card = CATEGORY_CARD[c.category];
  const live = safeLiveUrl(c.liveUrl ?? undefined);
  return {
    id: `case-${c.slug}`,
    kind: "verified",
    category: c.category,
    categoryLabel: card.label,
    initials: card.initials,
    title: c.title,
    tagline: c.tagline,
    summary: c.summary,
    thumbnailSrc: c.coverUrl,
    thumbnailAlt: c.coverAlt || c.title,
    ...(c.industry ? { industry: c.industry } : {}),
    ...(c.period ? { period: c.period } : {}),
    ...(c.deliverables.length ? { deliverables: c.deliverables } : {}),
    ...(live ? { liveUrl: live } : {}),
    presetServices: c.presetServices.filter(isService),
    ...(c.presetOther ? { presetOther: c.presetOther } : {}),
    href: `/works/${c.slug}`,
  };
}

/** 레일 순서: 실제 사례(앞) + 콘셉트(뒤). 실제 사례가 없거나 못 읽으면 콘셉트만 */
export const railItems = (cases: readonly PublicCase[] | null): PortfolioItem[] => [
  ...(cases ?? []).flatMap((c) => caseToPortfolioItem(c) ?? []),
  ...PORTFOLIO_ITEMS,
];

/** 다른 페이지(/works)에서 홈 상담 폼으로: 서비스를 주소에 실어 보낸다(폼이 처음 열릴 때 읽음) */
export function contactHref(services: readonly string[], other?: string | null): string {
  const q = new URLSearchParams();
  for (const v of services) q.append("service", v);
  if (other) q.set("other", other);
  const qs = q.toString();
  return `/${qs ? `?${qs}` : ""}#contact`;
}

/** FLOW-B-FE-01 /works 목록 문구(AGY 인계서 화면 ①) */
export const WORKS_COPY = {
  title: "나다움 작업물",
  sub: "고객의 공개 동의를 받은 실제 사례를 먼저 보여 드리고, 참고용 콘셉트 시안을 구분해 안내합니다.",
  cta: "이 작업들처럼 의뢰하기",
  verifiedHead: "확인된 실제 사례",
  conceptHead: "참고용 콘셉트 시안",
  empty: "아직 공개된 실제 사례가 없습니다. 참고용 콘셉트 시안을 먼저 둘러보세요.",
  badge: { verified: "확인된 실제 사례", concept: "콘셉트 시안" },
} as const;

/** /works/[slug] 상세 문구(화면 ②) */
export const DETAIL_COPY = {
  back: "← 작업물 목록",
  summary: "작업 요약 · 제작 포인트",
  overview: "프로젝트 개요",
  kind: "사례 구분",
  category: "분야",
  industry: "업종",
  period: "제작 기간",
  deliverables: "납품 항목",
  cta: "이 작업처럼 의뢰하기",
  live: "실제 운영 사이트 보기 ↗",
  error: "사례를 불러오지 못했습니다. 잠시 후 다시 열어 주세요.",
} as const;
