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

// AUTOKIT-SHARED-KEYS-01: 연동은 모든 관리자 계정이 같이 쓰는 1줄. 토큰은 줄 주인(저장한 관리자) id 로 푼다
export async function getThreadsAccountForUser(_userId: string): Promise<ThreadsAccountForUser | null> {
  const { data, error } = await (await createClient())
    .from("autokit_threads_accounts")
    .select("user_id, threads_user_id, username, access_token, token_expires_at")
    .maybeSingle();
  if (error) throw new Error("Threads 계정 정보를 불러오지 못했습니다.");
  return data ? openThreadsAccount(data.user_id as string, data as ThreadsAccountForUser) : null;
}

export async function saveThreadsAccount(userId: string, account: ThreadsAccountForUser): Promise<void> {
  const sb = await createClient();
  // 다른 관리자가 연결해 둔 줄을 지우고 내 이름으로 다시 쓴다(1줄)
  const del = await sb.from("autokit_threads_accounts").delete().neq("user_id", userId);
  if (del.error) throw new Error("Threads 계정을 저장하지 못했습니다.");
  const { error } = await sb
    .from("autokit_threads_accounts")
    .upsert({ ...account, user_id: userId, access_token: encryptKey(account.access_token, owner(userId)), updated_at: new Date().toISOString() });
  if (error) throw new Error("Threads 계정을 저장하지 못했습니다.");
}
