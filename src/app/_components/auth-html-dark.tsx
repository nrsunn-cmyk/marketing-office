"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * 인증 화면이 보이는 동안만 화면 밖 바탕(당김 튕김·스크롤바)도 어둡게 한다(AUTH-ALWAYS-DARK-01).
 * 서버 HTML 에 켜진 채로 나가므로 첫 화면·JS 없음에서도 어둡다. 다른 화면으로 옮기면 Next(Cache Components)가
 * 이 화면을 지우지 않고 Activity 로 숨긴다(display:none). 근거: next/dist/docs/01-app/02-guides/preserving-ui-state.md 「Global styles」
 * - 링크 이동: 숨길 때 정리가 돌아 media="not all"
 * - 서버 동작 redirect(로그인 → /workspace): 숨기기만 되고 정리가 안 돌았다(Tester QA-AUTH-ALWAYS-DARK-R2 D1-b)
 *   → 감싼 화면이 실제로 보이는지(크기 상자가 있는지)를 ResizeObserver 로 따라가 켜고 끈다. display:none 이 되면 크기가 0 이 되어 알림이 온다
 * CSS :has(.screen) 는 숨겨 남은 화면에도 맞아 쓰지 않는다(R1 D1).
 */
export function AuthHtmlDark() {
  const ref = useRef<HTMLStyleElement>(null);
  useLayoutEffect(() => {
    const style = ref.current;
    const screen = style?.parentElement;
    if (!style || !screen) return;
    const sync = () => {
      style.media = screen.getClientRects().length > 0 ? "" : "not all";
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(screen);
    return () => {
      ro.disconnect();
      style.media = "not all";
    };
  }, []);
  // color-scheme 은 globals.css 의 :root·[data-theme] 규칙보다 앞서야 해서 !important
  return <style ref={ref}>{"html{background:#040508;color-scheme:dark!important}"}</style>;
}
