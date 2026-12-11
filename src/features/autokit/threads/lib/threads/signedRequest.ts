import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { decryptKey } from "@/features/autokit/shared/crypto";
import { createClient } from "@/features/autokit/shared/supabase";

/** Meta 「제거·삭제 콜백」. 로그인이 없으므로 본인 앱 시크릿으로 Meta 서명(signed_request)을 확인한 연결만 지운다. */
async function metaRpc(threadsUserId: string, deleteUser: string | null): Promise<Array<{ userId: string; secret: string }>> {
  const key = process.env.PUBLIC_INQUIRY_SIGNING_KEY?.trim();
  if (!key) throw new Error("서버 서명 키가 없습니다.");
  const at = Date.now();
  const nonce = randomUUID();
  const signature = createHmac("sha256", key).update(`autokit_threads_meta|${at}|${nonce}|${threadsUserId}|${deleteUser ?? ""}`, "utf8").digest("hex");
  const { data, error } = await (await createClient()).rpc("autokit_threads_meta", {
    p_threads_user_id: threadsUserId,
    p_delete_user: deleteUser,
    p_signed_at: at,
    p_nonce: nonce,
    p_signature: signature,
  });
  if (error) throw new Error(error.code ?? "UNKNOWN");
  return data as Array<{ userId: string; secret: string }>;
}

/** 서명이 맞아 지운 연결 수. 형식이 틀리면 null. */
export async function deleteBySignedRequest(signedRequest: string | null): Promise<number | null> {
  const [sig, body] = (signedRequest ?? "").split(".", 2);
  if (!sig || !body) return null;
  let threadsUserId: string;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { algorithm?: string; user_id?: string | number };
    if (p.algorithm?.toUpperCase() !== "HMAC-SHA256" || !p.user_id) return null;
    threadsUserId = String(p.user_id);
  } catch {
    return null;
  }
  const given = Buffer.from(sig, "base64url");
  let deleted = 0;
  for (const { userId, secret } of await metaRpc(threadsUserId, null)) {
    const expected = createHmac("sha256", decryptKey(secret, `${userId}:threads_app_secret`)).update(body).digest();
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) continue;
    await metaRpc(threadsUserId, userId);
    deleted += 1;
  }
  return deleted;
}
