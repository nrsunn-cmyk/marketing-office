"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * 인증 화면이 보이는 동안만 화면 밖 바탕(당김 튕김·스크롤바)도 어둡게 한다(AUTH-ALWAYS-DARK-01).
 * 서버 HTML 에 켜진 채로 나가므로 첫 화면·JS 없음에서도 어둡다. 다른 화면으로 옮기면 Next(Cache Components)가
 * 이 화면을 지우지 않고 Activity 로 숨기는데, 숨길 때 정리가 돌아 media="not all" 로 꺼지고, 다시 보이면 켠다.
 * CSS :has(.screen) 는 숨겨 남은 화면에도 맞아 새 화면까지 어두워졌다(QA-AUTH-ALWAYS-DARK-R1 D1).
 * 근거: node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md 「Global styles」
 */
export function AuthHtmlDark() {
  const ref = useRef<HTMLStyleElement>(null);
  useLayoutEffect(() => {
    const style = ref.current;
    if (style) style.media = "";
    return () => {
      if (style) style.media = "not all";
    };
  }, []);
  // color-scheme 은 globals.css 의 :root·[data-theme] 규칙보다 앞서야 해서 !important
  return <style ref={ref}>{"html{background:#040508;color-scheme:dark!important}"}</style>;
}
