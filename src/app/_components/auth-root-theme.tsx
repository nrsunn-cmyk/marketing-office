"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect } from "react";
import { isDarkEdgePath } from "./auth-paths";

/**
 * 인증 화면 밖 바탕(당김 튕김·스크롤바) 어둡게 켜고 끄기(AUTH-ALWAYS-DARK-EDGE-FIX-03).
 * 루트 layout 에 있어 숨겨지지 않는다. 주소가 바뀌면(링크·뒤로가기·서버 동작 redirect 모두) <html data-auth-dark> 를 on/off 로 둔다.
 * 인증 화면의 바탕 style 은 off 가 아닐 때만 맞으므로, 떠난 뒤 숨어 남은 인증 화면의 style 은 힘을 잃는다.
 * 숨은 화면의 정리 함수(Activity)나 크기 관찰에 기대던 앞 방식은 처음 연 /login 에서 로그인 redirect 뒤 꺼지지 않았다(Tester R2·R3 D1-b).
 * 아무것도 그리지 않는다.
 */
export function AuthRootTheme() {
  const pathname = usePathname();
  useLayoutEffect(() => {
    document.documentElement.dataset.authDark = isDarkEdgePath(pathname) ? "on" : "off";
  }, [pathname]);
  return null;
}
