import { describe, expect, it } from "vitest";
import { SOURCE_UPLOAD_ERROR_MESSAGES, sourceUploadErrorFromDb } from "@/domain/assets/direct-upload";
import { sourceUploadErrorText } from "../_components/source-upload-model";

describe("자료실 용량 가득 참(Tester O1)", () => {
  it("DB QUOTA_EXCEEDED 는 업로드 창에 서버의 분명한 안내로 보인다(성공처럼 보이지 않는다)", () => {
    const e = sourceUploadErrorFromDb("QUOTA_EXCEEDED: 자료실 용량(500MB)이 가득 찼습니다");
    expect(e.uploadCode).toBe("QUOTA_EXCEEDED");
    expect(sourceUploadErrorText({ message: e.message, uploadCode: e.uploadCode })).toBe(SOURCE_UPLOAD_ERROR_MESSAGES.QUOTA_EXCEEDED);
    expect(SOURCE_UPLOAD_ERROR_MESSAGES.QUOTA_EXCEEDED).toContain("휴지통을 비우거나");
  });
});
