/** 외부 서비스 호출 공통 시간제한. 시간이 넘으면 끊고 한글로 안내한다(요금이 두 번 나갈 수 있어 자동 재시도는 없음). */

export const isTimeout = (e: unknown) => e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");

export const timeoutMessage = (name: string, ms: number) => `${name} 응답이 ${Math.round(ms / 1000)}초 안에 오지 않았습니다. 잠시 후 다시 시도해 주세요.`;

export async function timedFetch(name: string, url: string, init: RequestInit = {}, ms = 30_000): Promise<Response> {
  const rethrow = (e: unknown): never => {
    throw isTimeout(e) ? Object.assign(new Error(timeoutMessage(name, ms)), { name: "TimeoutError" }) : e; // 부르는 쪽도 isTimeout으로 가려낼 수 있게 이름을 남긴다
  };
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) }).catch(rethrow);
  // 제한 시간은 본문을 읽는 동안에도 흐른다. 머리글만 오고 본문이 멈춘 경우도 같은 안내로 바꾼다
  for (const read of ["json", "text"] as const) {
    const original = res[read]?.bind(res);
    if (original) res[read] = () => original().catch(rethrow);
  }
  return res;
}
