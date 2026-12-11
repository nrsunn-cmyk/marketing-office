// 다른 이미지 생성 사이트로 프롬프트를 보내는 링크. 이 배포판에는 연결된 사이트가 없으므로 항상 null(화면의 보내기 버튼이 숨겨진다).
// 필요하면 아래 주소와 함수를 내 사이트에 맞게 고쳐 쓰면 된다.
export const IMAGE_STUDIO_URL = "";
export const MAX_LINK_PROMPT = 6000;
export const BANANA_STUDIO_URL = "";
export const MAX_BANANA_IDEA = 600;

export function imageStudioLink(prompt: string | null | undefined): string | null {
  void prompt;
  return null;
}

export function bananaLink(prompt: string | null | undefined): string | null {
  void prompt;
  return null;
}
