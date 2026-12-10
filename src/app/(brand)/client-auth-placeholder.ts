"use server";

import type { FormState } from "../_components/form-state";
import type { ConsentTexts } from "../_components/client-join";

/**
 * FLOW-D D2 고객 가입·로그인 서버 자리.
 * shortcut: 동작은 늘 거절하고 동의 글은 늘 없음(계정·세션을 만들지 않음). Backend 499966d 가 합쳐지면 두 화면의 import 를
 * src/features/client-accounts/auth-actions(동작 4개)·server(읽기 2개)로 바꾸고 이 파일을 지운다
 */
const NOT_READY = "고객 가입·로그인을 준비하고 있습니다. 나다움에 문의해 주세요.";

/** 칸: token, email, password, passwordConfirm, agreeTerms, agreePrivacy, termsVersion, privacyVersion */
export async function clientSignupAction(prev: FormState, fd: FormData): Promise<FormState> {
  void [prev, fd];
  return { message: NOT_READY };
}

/** 칸: email, password, token(초대 링크에서 왔을 때만) */
export async function clientLoginAction(prev: FormState, fd: FormData): Promise<FormState> {
  void [prev, fd];
  return { message: NOT_READY };
}

/** 로그인한 채 연결하기. 칸: token + 동의 칸 4개 */
export async function clientAcceptInviteAction(prev: FormState, fd: FormData): Promise<FormState> {
  void [prev, fd];
  return { message: NOT_READY };
}

export async function clientSignOutAction(): Promise<void> {}

export async function clientConsentTexts(): Promise<ConsentTexts | null> {
  return null;
}

export async function clientSessionEmail(): Promise<string | null> {
  return null;
}
