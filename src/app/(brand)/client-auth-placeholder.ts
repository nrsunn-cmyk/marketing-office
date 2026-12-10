"use server";

import type { FormState } from "../_components/form-state";

/**
 * FLOW-D D2 고객 가입·로그인 서버 동작 자리.
 * shortcut: 늘 거절만 한다(계정·세션을 만들지 않음). Backend 의 src/features/client-accounts/auth-actions.ts 가 오면 두 화면의 import 를 그쪽으로 바꾸고 이 파일을 지운다
 */
const NOT_READY = "고객 가입·로그인을 준비하고 있습니다. 나다움에 문의해 주세요.";

/** 칸: token, email, password, passwordConfirm, agreeTerms, agreePrivacy */
export async function clientSignupAction(prev: FormState, fd: FormData): Promise<FormState> {
  void [prev, fd];
  return { message: NOT_READY };
}

/** 칸: email, password, token(초대 링크에서 왔을 때만) */
export async function clientLoginAction(prev: FormState, fd: FormData): Promise<FormState> {
  void [prev, fd];
  return { message: NOT_READY };
}
