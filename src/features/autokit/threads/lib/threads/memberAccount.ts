import "server-only";
import { decryptKey, encryptKey } from "@/features/autokit/shared/crypto";
import { createClient } from "@/features/autokit/shared/supabase";

const owner = (userId: string) => `${userId}:threads_access_token`;

export interface ThreadsAccountForUser {
  threads_user_id: string;
  username: string | null;
  access_token: string;
  token_expires_at: string | null;
}

/** DB 줄(토큰은 암호문) → 쓸 수 있는 계정 */
export function openThreadsAccount(userId: string, row: ThreadsAccountForUser): ThreadsAccountForUser {
  return { ...row, access_token: decryptKey(row.access_token, owner(userId)) };
}

export async function getThreadsAccountForUser(userId: string): Promise<ThreadsAccountForUser | null> {
  const { data, error } = await (await createClient())
    .from("autokit_threads_accounts")
    .select("threads_user_id, username, access_token, token_expires_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Threads 계정 정보를 불러오지 못했습니다.");
  return data ? openThreadsAccount(userId, data as ThreadsAccountForUser) : null;
}

export async function saveThreadsAccount(userId: string, account: ThreadsAccountForUser): Promise<void> {
  const { error } = await (await createClient())
    .from("autokit_threads_accounts")
    .upsert({ ...account, user_id: userId, access_token: encryptKey(account.access_token, owner(userId)), updated_at: new Date().toISOString() });
  if (error) throw new Error("Threads 계정을 저장하지 못했습니다.");
}
