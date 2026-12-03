"use client";

import { useEffect } from "react";

/**
 * 인증 화면이 떠 있는 동안만 <html data-auth-screen> 을 붙여 화면 밖 바탕(당김 튕김·스크롤바)도 어둡게 한다(globals.css).
 * CSS :has(.screen) 는 다른 화면으로 옮긴 뒤 숨겨져 남은 인증 화면에도 맞아 새 화면까지 어두워졌다(Tester QA-AUTH-ALWAYS-DARK-R1 D1).
 * 효과는 화면이 숨겨지거나 빠질 때 정리되므로 표시도 같이 떨어진다. 옮길 때는 앞 화면 정리가 새 화면 효과보다 먼저 돈다.
 */
export function AuthHtmlDark() {
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.authScreen = "";
    return () => {
      delete html.dataset.authScreen;
    };
  }, []);
  return null;
}
