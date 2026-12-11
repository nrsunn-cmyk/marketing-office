// 이 프로그램의 운영 설정. 설치자 본인 Vercel·Supabase에서 독립적으로 동작한다(자체 가입·로그인, 로그인한 본인은 바로 사용).
// NEXT_PUBLIC_* 값은 빌드할 때 박혀 들어가므로 화면 코드에서도 안전하게 쓸 수 있다.
export const IS_STANDALONE = true;

/** 내 사이트 주소(끝 / 없이). 예: https://my-shorts.vercel.app */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "");

/** 화면에 보이는 운영자(브랜드) 이름(비우면 표시 안 함). */
export const BRAND_NAME = (process.env.NEXT_PUBLIC_BRAND_NAME ?? "").trim();

/** 외부 메인 사이트 주소 — 쓰지 않는다(빈 문자열이면 호출부가 링크를 숨긴다). */
export const MAIN_SITE_URL = "";

/** 브라우저 탭 제목: "프로그램 이름 | 브랜드" (브랜드가 비면 프로그램 이름만) */
export function brandTitle(title: string): string {
  return BRAND_NAME ? `${title} | ${BRAND_NAME}` : title;
}
