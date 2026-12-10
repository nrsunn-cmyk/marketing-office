import { describe, expect, it } from "vitest";
import { formatBytes, formatTag, libraryHref, thumbMode, trashDayLabel, videoPosterSrc, mediaLoadFailed, trashDaysLeft, uploadOwnerOf, usagePct } from "./library-model";

const base = { cat: null, kind: null, q: "", sort: null, trash: false };

describe("자료실 1안 화면 계산", () => {
  it("주소: 기본값은 빼고, 조건은 유지하고, 쪽 정보는 덧붙인다", () => {
    expect(libraryHref(base)).toBe("/assets");
    expect(libraryHref({ ...base, sort: "new" })).toBe("/assets");
    expect(libraryHref({ ...base, cat: "image", q: "로고 %", sort: "name", trash: true, sel: "a1" })).toBe("/assets?trash=1&cat=image&q=%EB%A1%9C%EA%B3%A0+%25&sort=name&sel=a1");
    expect(libraryHref({ ...base, kind: "url" }, { page: "2", cursor: null })).toBe("/assets?kind=url&page=2");
  });

  it("휴지통 남은 날: 30일 보관, 지난 날만큼 줄고 0 아래로 가지 않는다", () => {
    const now = Date.parse("2026-12-09T00:00:00Z");
    expect(trashDaysLeft("2026-12-09T00:00:00Z", 30, now)).toBe(30);
    expect(trashDaysLeft("2026-12-07T23:00:00Z", 30, now)).toBe(29);
    expect(trashDaysLeft("2026-11-01T00:00:00Z", 30, now)).toBe(0);
  });

  it("미디어 실패 판정(TS-03): 화면이 살아나기 전에 실패한 그림·영상도 잡는다", () => {
    expect(mediaLoadFailed({ complete: true, naturalWidth: 0 })).toBe(true);
    expect(mediaLoadFailed({ complete: true, naturalWidth: 640 })).toBe(false);
    expect(mediaLoadFailed({ complete: false, naturalWidth: 0 })).toBe(false);
    expect(mediaLoadFailed({ networkState: 3, error: null })).toBe(true);
    expect(mediaLoadFailed({ networkState: 2, error: { code: 2 } })).toBe(true);
    expect(mediaLoadFailed({ networkState: 1, error: null })).toBe(false);
    expect(mediaLoadFailed({ networkState: 0, error: null })).toBe(false);
  });
  it("영상 카드 첫 장면 주소: 서명 쿼리는 그대로, 0.1초 조각만 붙인다", () => {
    expect(videoPosterSrc("https://s/v.mp4?token=a%2Bb")).toBe("https://s/v.mp4?token=a%2Bb#t=0.1");
    expect(videoPosterSrc("https://s/v.mp4#t=5")).toBe("https://s/v.mp4#t=0.1");
  });

  it("휴지통 배지: 남은 날은 D-n, 0일(곧 자동 정리)은 「삭제 대기」", () => {
    expect(trashDayLabel(12)).toBe("D-12");
    expect(trashDayLabel(1)).toBe("D-1");
    expect(trashDayLabel(0)).toBe("삭제 대기");
  });

  it("크기와 용량 비율", () => {
    expect(formatBytes(null)).toBe("");
    expect(formatBytes(512)).toBe("512B");
    expect(formatBytes(50 * 1024 * 1024)).toBe("50.0MB");
    expect(formatBytes(1.5 * 1024 ** 3)).toBe("1.5GB");
    expect(usagePct(250, 500)).toBe(50);
    expect(usagePct(900, 500)).toBe(100);
    expect(usagePct(1, 0)).toBe(0);
  });

  it("형식 글자와 썸네일 방식: 주소가 없으면 언제나 형식 글자", () => {
    expect(formatTag({ kind: "file", display_name: "소개서.final.PDF" })).toBe("PDF");
    expect(formatTag({ kind: "file", display_name: "이름없음" })).toBe("파일");
    expect(formatTag({ kind: "url", display_name: "https://x" })).toBe("링크");
    expect(formatTag({ kind: "text", display_name: null })).toBe("메모");
    expect(thumbMode({ category: "image", thumb_url: "https://s/x" })).toBe("image");
    expect(thumbMode({ category: "video", thumb_url: "https://s/x" })).toBe("video");
    expect(thumbMode({ category: "audio", thumb_url: "https://s/x" })).toBe("audio");
    expect(thumbMode({ category: "document", thumb_url: "https://s/x" })).toBe("tag");
    expect(thumbMode({ category: "image", thumb_url: null })).toBe("tag");
  });

  it("업로드 대상: 고객이나 프로젝트 하나만, 고르지 않으면 막는다", () => {
    const id = "11111111-2222-4333-8444-555555555555";
    expect(uploadOwnerOf(`client:${id}`)).toEqual({ clientId: id, projectId: null });
    expect(uploadOwnerOf(`project:${id}`)).toEqual({ clientId: null, projectId: id });
    expect(uploadOwnerOf("")).toBeNull();
    expect(uploadOwnerOf(`team:${id}`)).toBeNull();
    expect(uploadOwnerOf("client:x")).toBeNull();
  });
});
