import "server-only";

/** cron-job.org REST API. 회원 본인 계정에 1분마다 우리 실행 주소를 부르는 작업을 만든다(머리글에는 예약 전용 토큰만). */
const API_BASE = "https://api.cron-job.org";

export type CronJobSummary = {
  jobId: number;
  url: string;
  enabled: boolean;
  lastStatus: number;
  lastExecution: number;
  nextExecution: number | null;
};

async function call<T>(apiKey: string, method: "GET" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${apiKey}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    if (response.status === 401) throw new Error("cron-job.org API 키가 올바르지 않습니다. 콘솔 Settings에서 키를 다시 복사해 주세요.");
    if (response.status === 403) throw new Error("cron-job.org가 요청을 거부했습니다. API 키에 IP 제한이 걸려 있으면 해제해 주세요(Vercel 서버 주소는 계속 바뀝니다).");
    if (response.status === 429) throw new Error("cron-job.org 하루 호출 한도(기본 100회)를 넘었습니다. 내일 다시 시도해 주세요.");
    throw new Error(`cron-job.org 요청이 실패했습니다(HTTP ${response.status}). 잠시 뒤 다시 시도해 주세요.`);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : {}) as T;
}

function jobBody(url: string, bearerToken: string, title: string) {
  return {
    job: {
      url,
      enabled: true,
      title,
      saveResponses: false,
      requestMethod: 0,
      requestTimeout: 30,
      schedule: { timezone: "Asia/Seoul", expiresAt: 0, hours: [-1], mdays: [-1], minutes: [-1], months: [-1], wdays: [-1] },
      extendedData: { headers: { Authorization: `Bearer ${bearerToken}` } },
    },
  };
}

export async function findDispatchJob(apiKey: string, url: string): Promise<CronJobSummary | null> {
  const { jobs } = await call<{ jobs?: CronJobSummary[] }>(apiKey, "GET", "/jobs");
  return (jobs ?? []).find((job) => job.url === url) ?? null;
}

/** 같은 주소의 작업이 있으면 설정을 덮어쓰고(중복 생성 방지), 없으면 새로 만든다. */
export async function upsertDispatchJob(apiKey: string, url: string, bearerToken: string, title: string): Promise<number> {
  const existing = await findDispatchJob(apiKey, url);
  if (existing) {
    await call(apiKey, "PATCH", `/jobs/${existing.jobId}`, jobBody(url, bearerToken, title));
    return existing.jobId;
  }
  const { jobId } = await call<{ jobId: number }>(apiKey, "PUT", "/jobs", jobBody(url, bearerToken, title));
  return jobId;
}

/** 작업 켜기/끄기(작업은 지우지 않음). 작업이 없으면 false. */
export async function setDispatchJobEnabled(apiKey: string, url: string, enabled: boolean): Promise<boolean> {
  const existing = await findDispatchJob(apiKey, url);
  if (!existing) return false;
  if (existing.enabled !== enabled) await call(apiKey, "PATCH", `/jobs/${existing.jobId}`, { job: { enabled } });
  return true;
}

export async function deleteDispatchJob(apiKey: string, url: string): Promise<boolean> {
  const existing = await findDispatchJob(apiKey, url);
  if (!existing) return false;
  await call(apiKey, "DELETE", `/jobs/${existing.jobId}`);
  return true;
}
