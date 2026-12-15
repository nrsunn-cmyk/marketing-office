import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { siteUrl } from "@/server/env";
import { getUserApiKey } from "./api-keys";
import { deleteDispatchJob, setDispatchJobEnabled, upsertDispatchJob } from "./cron-job-org";
import { createClient } from "./supabase";

/**
 * 예약 발행 실행 방식(원본 배포 키트 기본값): 본인 cron-job.org 가 1분마다 우리 실행 주소를 부른다.
 * 남은 예약이 생기면 작업을 켜고, 없으면 끈다. 실행 주소 토큰은 DB 에 해시만 둔다.
 */
const PROGRAMS = {
  threads: { posts: "autokit_threads_posts", title: "나다움 쓰레드 예약 발행(1분)" },
  insta: { posts: "autokit_insta_posts", title: "나다움 인스타 예약 발행(1분)" },
} as const;
export type SchedulerProgram = keyof typeof PROGRAMS;
const TABLE = "autokit_member_scheduler";
const CRON = "cronjob_org_api_key";
const now = () => new Date().toISOString();

export const dispatchUrl = (program: SchedulerProgram) => `${siteUrl()}/api/autokit/${program}/dispatch`;

type Row = { token_hash: string | null; active: boolean; paused: boolean };

async function row(program: SchedulerProgram, userId: string): Promise<Row | null> {
  const { data } = await (await createClient()).from(TABLE).select("token_hash, active, paused").eq("user_id", userId).eq("program", program).maybeSingle();
  return data as Row | null;
}

async function save(program: SchedulerProgram, userId: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await (await createClient()).from(TABLE).upsert({ user_id: userId, program, updated_at: now(), ...patch }, { onConflict: "user_id,program" });
  if (error) throw new Error("예약 실행 상태를 저장하지 못했습니다.");
}

async function remaining(program: SchedulerProgram, userId: string): Promise<number> {
  const { count } = await (await createClient()).from(PROGRAMS[program].posts).select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "scheduled");
  return count ?? 0;
}

/** 예약 전 확인: 키가 없으면 안내 문구를 돌려준다. */
export async function scheduleBlockReason(userId: string): Promise<string | null> {
  return (await getUserApiKey(userId, CRON)) ? null : "예약 발행에는 관리자 공용 cron-job.org API 키가 필요합니다. 설정 → ⏰ 예약 발행에서 키를 등록해 주세요.";
}

/** 예약 직후: cron-job.org 작업이 실제로 켜져 있게 한다. 일시정지 중이면 켜지 않는다. */
export async function ensureSchedulerRunning(program: SchedulerProgram, userId: string): Promise<boolean> {
  const current = await row(program, userId);
  const key = await getUserApiKey(userId, CRON);
  if (!key || current?.paused) return false;
  const url = dispatchUrl(program);
  if (!(current?.token_hash && (await setDispatchJobEnabled(key, url, true)))) {
    // 처음이거나 cron-job.org 에서 작업을 지운 경우. 토큰을 먼저 저장해야 첫 호출이 거절되지 않는다
    const token = `ak_${randomBytes(32).toString("hex")}`;
    await save(program, userId, { token_hash: createHash("sha256").update(token).digest("hex") });
    await upsertDispatchJob(key, url, token, PROGRAMS[program].title);
  }
  await save(program, userId, { active: true });
  return true;
}

export async function pauseScheduler(program: SchedulerProgram, userId: string): Promise<{ jobStopped: boolean }> {
  // 먼저 저장한다. 작업 끄기가 실패해도 실행 주소가 일시정지를 보고 발행하지 않는다
  await save(program, userId, { paused: true, active: false });
  const key = await getUserApiKey(userId, CRON);
  if (!key) return { jobStopped: true };
  try {
    await setDispatchJobEnabled(key, dispatchUrl(program), false);
    return { jobStopped: true };
  } catch {
    return { jobStopped: false };
  }
}

export async function resumeScheduler(program: SchedulerProgram, userId: string): Promise<{ started: boolean }> {
  await save(program, userId, { paused: false });
  if ((await remaining(program, userId)) === 0) return { started: false };
  try {
    return { started: await ensureSchedulerRunning(program, userId) };
  } catch (error) {
    await save(program, userId, { paused: true, active: false });
    throw error;
  }
}

/** cron-job.org 키를 바꾸거나 지우기 전: 옛 계정의 작업을 지우고 토큰을 무효로 한다. */
export async function detachSchedulers(userId: string): Promise<void> {
  const key = await getUserApiKey(userId, CRON);
  for (const program of Object.keys(PROGRAMS) as SchedulerProgram[]) {
    if (key) await deleteDispatchJob(key, dispatchUrl(program)).catch(() => undefined); // 키가 이미 무효일 수 있다
    if (await row(program, userId)) await save(program, userId, { token_hash: null, active: false });
  }
}

/** 새 키를 저장한 뒤: 남은 예약이 있으면 새 계정에서 다시 켠다. */
export async function attachSchedulers(userId: string): Promise<void> {
  for (const program of Object.keys(PROGRAMS) as SchedulerProgram[]) {
    if ((await remaining(program, userId)) > 0) await ensureSchedulerRunning(program, userId);
  }
}

export type SchedulerState = { state: "no-key" | "paused" | "running" | "idle"; scheduled: number };

/** 화면 표시용(cron-job.org 를 부르지 않는다). */
export async function schedulerState(program: SchedulerProgram, userId: string): Promise<SchedulerState> {
  const [key, r, scheduled] = await Promise.all([getUserApiKey(userId, CRON), row(program, userId), remaining(program, userId)]);
  return { scheduled, state: r?.paused ? "paused" : !key ? "no-key" : r?.active ? "running" : "idle" };
}
