import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** API 키 암호화(AES-256-GCM). 사용자·제공자를 묶어 다른 줄로 옮겨 붙인 암호문은 풀리지 않는다. */
export const ENC_KEY_MISSING = "API 키 저장 기능이 아직 켜져 있지 않습니다. 서버에 AUTOKIT_ENCRYPTION_KEY(32바이트 base64)를 설정해 주세요.";

function secret(): Buffer {
  const key = Buffer.from(process.env.AUTOKIT_ENCRYPTION_KEY?.trim() ?? "", "base64");
  if (key.length !== 32) throw new Error(ENC_KEY_MISSING);
  return key;
}

export function encryptKey(plain: string, owner: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", secret(), iv).setAAD(Buffer.from(owner));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
}

export function decryptKey(stored: string, owner: string): string {
  if (!stored.startsWith("v1.")) throw new Error("저장된 API 키 형식이 올바르지 않습니다.");
  const raw = Buffer.from(stored.slice(3), "base64");
  const d = createDecipheriv("aes-256-gcm", secret(), raw.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(owner)).setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}
