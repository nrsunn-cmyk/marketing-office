import "server-only";
import { decryptKey, encryptKey } from "@/features/autokit/shared/crypto";
import { createClient } from "@/features/autokit/shared/supabase";
import type { InstagramAuthMethod } from "@/features/autokit/insta/types/post";

const owner = (userId: string) => `${userId}:insta_access_token`;

export interface InstaAccount {
  ig_user_id: string;
  ig_username: string | null;
  page_id: string | null;
  access_token: string;
  token_expires_at: string | null;
  auth_method: InstagramAuthMethod;
}

/** DB 줄(토큰은 암호문) → 쓸 수 있는 계정 */
export function openInstaAccount(userId: string, row: InstaAccount): InstaAccount {
  return { ...row, access_token: decryptKey(row.access_token, owner(userId)) };
}

// AUTOKIT-SHARED-KEYS-01: 연동은 모든 관리자 계정이 같이 쓰는 1줄. 토큰은 줄 주인(저장한 관리자) id 로 푼다
export async function getInstaAccountForUser(_userId: string): Promise<InstaAccount | null> {
  const { data, error } = await (await createClient())
    .from("autokit_insta_accounts")
    .select("user_id, ig_user_id, ig_username, page_id, access_token, token_expires_at, auth_method")
    .maybeSingle();
  if (error) throw new Error("인스타그램 계정 정보를 불러오지 못했습니다.");
  return data ? openInstaAccount(data.user_id as string, data as InstaAccount) : null;
}

export async function saveInstaAccount(userId: string, account: InstaAccount): Promise<void> {
  const sb = await createClient();
  // 다른 관리자가 연결해 둔 줄을 지우고 내 이름으로 다시 쓴다(1줄)
  const del = await sb.from("autokit_insta_accounts").delete().neq("user_id", userId);
  if (del.error) throw new Error("인스타그램 계정을 저장하지 못했습니다.");
  const { error } = await sb
    .from("autokit_insta_accounts")
    .upsert({ ...account, user_id: userId, access_token: encryptKey(account.access_token, owner(userId)), updated_at: new Date().toISOString() });
  if (error) throw new Error("인스타그램 계정을 저장하지 못했습니다.");
}
