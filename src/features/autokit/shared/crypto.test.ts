import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptKey, encryptKey, ENC_KEY_MISSING } from "./crypto";

afterEach(() => vi.unstubAllEnvs());

describe("자동화 도구 API 키 암호화", () => {
  it("되돌릴 수 있고, 원문이 남지 않으며, 다른 줄로 옮기면 풀리지 않는다", () => {
    vi.stubEnv("AUTOKIT_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    const enc = encryptKey("AIza-비밀", "u1:gemini");
    expect(enc).not.toContain("AIza");
    expect(decryptKey(enc, "u1:gemini")).toBe("AIza-비밀");
    expect(() => decryptKey(enc, "u2:gemini")).toThrow();
  });
  it("서버 암호 키가 없거나 짧으면 저장하지 않는다", () => {
    vi.stubEnv("AUTOKIT_ENCRYPTION_KEY", "c2hvcnQ=");
    expect(() => encryptKey("x", "u1:gemini")).toThrow(ENC_KEY_MISSING);
  });
});
