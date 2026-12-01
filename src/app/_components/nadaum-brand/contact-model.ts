import { SERVICE_OPTIONS, type ServiceOption } from "./brand-copy";

/**
 * NADAUM-BRAND-FRONT-01 공개 상담 폼의 화면 쪽 입력 검사(브라우저에서 먼저 막는 용도).
 * 칸 이름은 기획서 5절 데이터 필드(company_name 등)와 같다. 서버 검증·저장·제출 제한은 Backend 3B 몫이며 이 검사를 대신하지 않는다.
 */
export interface ContactInput {
  company_name: string;
  contact_name: string;
  phone: string;
  services: ServiceOption[];
  other_service: string;
  message: string;
  reference_url: string;
  desired_timeline: string;
  budget_range: string;
  privacy_consent: boolean;
}

export type ContactField =
  | "company_name"
  | "contact_name"
  | "phone"
  | "services"
  | "other_service"
  | "message"
  | "reference_url"
  | "desired_timeline"
  | "budget_range"
  | "privacy_consent";
export type ContactErrors = Partial<Record<ContactField, string>>;

export const CONTACT_LIMITS = { company: 80, name: 40, phone: 30, other: 80, message: 2000, url: 300, short: 80 } as const;

/** 검사 순서 = 화면 순서(첫 오류 칸으로 초점을 옮길 때 쓴다) */
export const FIELD_ORDER: ContactField[] = ["company_name", "contact_name", "phone", "reference_url", "services", "other_service", "message", "desired_timeline", "budget_range", "privacy_consent"];

const isService = (v: string): v is ServiceOption => (SERVICE_OPTIONS as readonly string[]).includes(v);

export function readContactForm(fd: FormData): ContactInput {
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const services = [...new Set(fd.getAll("services").map(String))].filter(isService);
  return {
    company_name: s("company_name"),
    contact_name: s("contact_name"),
    phone: s("phone"),
    services,
    other_service: services.includes("기타") ? s("other_service") : "",
    message: s("message"),
    reference_url: s("reference_url"),
    desired_timeline: s("desired_timeline"),
    budget_range: s("budget_range"),
    privacy_consent: fd.get("privacy_consent") === "on",
  };
}

export function validateContact(v: ContactInput): ContactErrors {
  const e: ContactErrors = {};
  if (!v.company_name) e.company_name = "업체명을 입력해 주세요.";
  else if (v.company_name.length > CONTACT_LIMITS.company) e.company_name = `업체명은 ${CONTACT_LIMITS.company}자 이내로 입력해 주세요.`;
  if (!v.contact_name) e.contact_name = "담당자 이름을 입력해 주세요.";
  else if (v.contact_name.length > CONTACT_LIMITS.name) e.contact_name = `담당자 이름은 ${CONTACT_LIMITS.name}자 이내로 입력해 주세요.`;
  const digits = v.phone.replace(/\D/g, "");
  if (!v.phone) e.phone = "연락처를 입력해 주세요.";
  else if (!/^[0-9+\-() ]+$/.test(v.phone) || digits.length < 8 || digits.length > 15 || v.phone.length > CONTACT_LIMITS.phone)
    e.phone = "연락 가능한 전화번호를 숫자로 입력해 주세요. (예: 010-0000-0000)";
  if (v.reference_url) {
    let ok = false;
    try {
      const u = new URL(v.reference_url);
      ok = (u.protocol === "https:" || u.protocol === "http:") && v.reference_url.length <= CONTACT_LIMITS.url;
    } catch {
      ok = false;
    }
    if (!ok) e.reference_url = "참고 URL은 https:// 로 시작하는 주소로 입력해 주세요.";
  }
  if (v.services.length === 0) e.services = "제작 희망 서비스를 1개 이상 선택해 주세요.";
  if (v.services.includes("기타")) {
    if (!v.other_service) e.other_service = "기타를 선택하셨다면 필요한 제작 내용을 한 줄로 적어 주세요.";
    else if (v.other_service.length > CONTACT_LIMITS.other) e.other_service = `기타 내용은 ${CONTACT_LIMITS.other}자 이내로 입력해 주세요.`;
  }
  if (!v.message) e.message = "간단한 요청 내용을 입력해 주세요.";
  else if (v.message.length > CONTACT_LIMITS.message) e.message = `요청 내용은 ${CONTACT_LIMITS.message}자 이내로 입력해 주세요.`;
  if (!v.privacy_consent) e.privacy_consent = "개인정보 수집·이용에 동의해 주세요.";
  return e;
}

export function firstErrorField(e: ContactErrors): ContactField | null {
  return FIELD_ORDER.find((f) => e[f]) ?? null;
}

/** 카드 미리 선택: 기존 선택을 지우지 않고 더한다(OR 병합, 화면 순서 유지) */
export function mergePreset(current: readonly string[], preset: readonly string[]): ServiceOption[] {
  const set = new Set([...current, ...preset]);
  return SERVICE_OPTIONS.filter((o) => set.has(o));
}

/**
 * 제출 결과. 서버 연결(NADAUM-BRAND-CONNECT-01, Backend 51913d4 submitPublicInquiryFromRequest)은 submit 함수로 주입한다.
 * - 'sent': 서버가 저장을 확인한 경우에만 → 성공 문구 + 접수 번호
 * - 'failed': validation(칸별 오류)·rate_limited·unavailable·error → 서버 문구, 입력 보존
 * - 주입이 없으면 'not_connected' → 미리보기 안내(가짜 성공 금지)
 */
/** 공개 폼 접수 상태(Backend getPublicInquiryIntake 와 같은 모양, ADMIN-BATCH1 ⑤) */
export interface ContactIntake {
  enabled: boolean;
  pausedMessage: string | null;
  fallbackPhone: string | null;
  fallbackEmail: string | null;
}
export interface PausedContact {
  kind: "phone" | "email";
  value: string;
  href: string;
}
/** 전화번호 글자 → tel: 링크(숫자와 + 만 남김). 숫자가 없으면 null */
export function telHref(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "");
  return /\d/.test(digits) ? `tel:${digits}` : null;
}

/**
 * 공개 홈 푸터에 보일 대표 전화(BRAND-PHONE-01). 관리자 설정값이 있고 전화 모양(숫자·+·괄호·공백·하이픈, 30자 이하,
 * DB 검사와 같은 규칙)이면 그 값, 아니면 기본값. 링크도 함께 돌려준다.
 */
export function footerPhone(saved: string | null | undefined, fallback: string): { value: string; href: string } {
  const v = saved?.trim() ?? "";
  const value = v.length <= 30 && /^[0-9+() -]+$/.test(v) && telHref(v) ? v : fallback;
  return { value, href: telHref(value) ?? "tel:" };
}

/**
 * 접수가 꺼졌을 때 보일 안내와 대체 연락처. 켜져 있으면 null(폼을 그린다).
 * 안내: 관리자 문구 → 연락처가 있으면 기본 문구, 없으면 '다시 찾아 주세요' 문구
 */
export function pausedView(
  intake: ContactIntake | undefined,
  copy: { pausedDefault: string; pausedNoContact: string },
): { message: string; contacts: PausedContact[] } | null {
  if (!intake || intake.enabled) return null;
  const contacts: PausedContact[] = [];
  const phone = intake.fallbackPhone?.trim();
  const phoneHref = phone ? telHref(phone) : null;
  if (phone && phoneHref) contacts.push({ kind: "phone", value: phone, href: phoneHref });
  const email = intake.fallbackEmail?.trim();
  if (email && /^[^\s@]+@[^\s@]+$/.test(email)) contacts.push({ kind: "email", value: email, href: `mailto:${email}` });
  const message = intake.pausedMessage?.trim() || (contacts.length > 0 ? copy.pausedDefault : copy.pausedNoContact);
  return { message, contacts };
}

export type ContactFailReason = "validation" | "rate_limited" | "unavailable" | "error";
export type ContactSubmitResult = { status: "sent"; refCode: string } | { status: "failed"; reason: ContactFailReason; message: string; errors?: ContactErrors };
/**
 * 사람 확인용 값: honeypot = 숨은 칸 값(사람은 비움), elapsedMs = 폼을 그린 뒤 지난 시간(ms, 브라우저 단조 시계).
 * 브라우저 시각(startedAt)을 보내면 사용자 PC 시계가 서버보다 빠를 때 정상 제출이 거절된다(Backend 검토 V1) →
 * 지난 시간만 보내고 서버 동작이 서버 시계로 시작 시각을 계산한다.
 */
export interface ContactSubmitMeta {
  honeypot: string;
  elapsedMs: number | null;
}
export type ContactSubmit = (input: ContactInput, meta: ContactSubmitMeta) => Promise<ContactSubmitResult>;

/** 자동 입력 방지 숨은 칸 이름(사람에게 보이지 않고 탭 순서에서 빠짐) */
export const HONEYPOT_FIELD = "website";
