import { describe, expect, it } from "vitest";
import { applyChanges, changedRanges, checkRevision, rangesOverlap } from "./diff";

const doc = (...l: string[]) => l.join("\n") + "\n";

describe("수정안 줄 비교(DEV-DOCS-01)", () => {
  it("같으면 바뀐 곳 없음, 줄 끝 CRLF 는 같은 것으로", () => {
    expect(changedRanges(doc("a", "b"), doc("a", "b"))).toEqual([]);
    expect(changedRanges("a\nb\n", "a\r\nb\r\n")).toEqual([]);
  });

  it("바꿈·지움·끼워 넣기 범위를 기준 판 줄 번호로", () => {
    expect(changedRanges(doc("a", "b", "c"), doc("a", "B", "c"))).toEqual([{ start: 2, end: 2 }]);
    expect(changedRanges(doc("a", "b", "c", "d"), doc("a", "d"))).toEqual([{ start: 2, end: 3 }]);
    expect(changedRanges(doc("a", "b"), doc("a", "x", "b"))).toEqual([{ start: 2, end: 1 }]); // 1줄 뒤에 끼움
    expect(changedRanges(doc("a", "b", "c", "d", "e"), doc("A", "b", "c", "d", "E"))).toEqual([{ start: 1, end: 1 }, { start: 5, end: 5 }]);
  });

  it("겹침 판정: 범위끼리, 끼워 넣기는 맞닿은 줄까지", () => {
    expect(rangesOverlap({ start: 2, end: 3 }, { start: 3, end: 5 })).toBe(true);
    expect(rangesOverlap({ start: 2, end: 3 }, { start: 4, end: 5 })).toBe(false);
    expect(rangesOverlap({ start: 4, end: 3 }, { start: 3, end: 3 })).toBe(true);
    expect(rangesOverlap({ start: 4, end: 3 }, { start: 6, end: 7 })).toBe(false);
    expect(rangesOverlap({ start: 4, end: 3 }, { start: 4, end: 3 })).toBe(true);
  });

  it("판정: 그대로 clean · 다른 곳만 바뀜 stale · 같은 줄 conflict · 기준 판 없음 missing", () => {
    const base = doc("# 제목", "한 줄", "두 줄", "세 줄");
    const ch = [{ start: 2, end: 2, text: "한 줄(고침)" }];
    expect(checkRevision(base, base, ch)).toEqual({ state: "clean" });
    expect(checkRevision(base, doc("# 제목", "한 줄", "두 줄", "세 줄(남)"), ch)).toEqual({ state: "stale", changed: [{ start: 4, end: 4 }] });
    expect(checkRevision(base, doc("# 제목", "한 줄(남)", "두 줄", "세 줄"), ch)).toEqual({ state: "conflict", ranges: [{ start: 2, end: 2 }], changed: [{ start: 2, end: 2 }] });
    expect(checkRevision(null, base, ch)).toEqual({ state: "missing" });
  });

  it("미리 보기 적용: 바꾸기·끼우기·지우기, 겹치거나 벗어나면 null", () => {
    const base = doc("a", "b", "c");
    expect(applyChanges(base, [{ start: 2, end: 2, text: "B" }])).toBe(doc("a", "B", "c"));
    expect(applyChanges(base, [{ start: 2, end: 1, text: "x\ny" }])).toBe(doc("a", "x", "y", "b", "c"));
    expect(applyChanges(base, [{ start: 3, end: 3, text: "" }])).toBe(doc("a", "b"));
    expect(applyChanges(base, [{ start: 1, end: 2, text: "z" }, { start: 2, end: 2, text: "w" }])).toBeNull();
    expect(applyChanges(base, [{ start: 5, end: 5, text: "z" }])).toBeNull();
  });
});
