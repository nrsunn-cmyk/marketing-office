/** 쓰레드·인스타 게시 공통: 응답 시간제한과, 게시 결과가 불확실할 때의 확인. */

const TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2;

export const PUBLISH_UNCERTAIN = "게시 결과를 확인하지 못했습니다. 실제로 올라갔는지 먼저 확인한 뒤 다시 게시해 주세요.";

/** Meta가 오류라고 답한 경우. 이 오류가 아니면(연결 끊김·시간 초과) 요청이 처리됐는지 알 수 없다. */
export class SnsApiError extends Error {}

export async function snsFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") throw new Error(`Meta 서버가 ${TIMEOUT_MS / 1000}초 안에 답하지 않았습니다. 잠시 후 다시 시도해 주세요.`);
    throw e;
  }
}

/**
 * 준비된 컨테이너를 게시하고 게시물 번호를 돌려준다. 오류가 나면 컨테이너 상태를 다시 물어,
 * 이미 올라갔으면 성공으로 본다(이때는 번호를 알 수 없어 null). 확인할 수 없으면 다시 보내지 않는다.
 */
export async function publishOnce(publish: () => Promise<string>, readStatus: () => Promise<string | undefined>): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await publish();
    } catch (e) {
      // Meta가 오류 문구로 "Timeout"을 돌려주는 일시적 오류. 이때도 실제로는 올라갔을 수 있다
      const transient = e instanceof SnsApiError && /timeout/i.test(e.message);
      if (transient) await new Promise((resolve) => setTimeout(resolve, 1_500 * (attempt + 1)));
      const status = await readStatus().catch(() => undefined);
      if (status === "PUBLISHED") return null;
      if (e instanceof SnsApiError && !transient) throw e;
      if (!transient || status !== "FINISHED" || attempt === MAX_RETRIES) throw new Error(PUBLISH_UNCERTAIN);
    }
  }
}
