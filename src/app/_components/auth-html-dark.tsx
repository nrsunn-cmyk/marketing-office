/**
 * 인증 화면의 화면 밖 바탕(당김 튕김·스크롤바)도 어둡게 하는 style(AUTH-ALWAYS-DARK-01).
 * 서버 HTML 에 그대로 나가 첫 화면·JS 없음에서도 어둡다. 다른 화면으로 떠나면 루트의 AuthRootTheme 가
 * <html data-auth-dark="off"> 로 두어 숨어 남은 이 style 이 맞지 않게 한다(EDGE-FIX-03).
 * 바탕은 카드 화면(.screen)과 같은 #07050e(LOGIN-PURPLE-1 N1: 첫 화면·당김 튕김 색 통일).
 * color-scheme 은 globals.css 의 :root·[data-theme] 규칙보다 앞서야 해서 !important
 */
export function AuthHtmlDark() {
  return <style>{':root:not([data-auth-dark="off"]){background:#07050e;color-scheme:dark!important}'}</style>;
}
