import { describe, expect, it } from "vitest";
import {
  background,
  colors,
  fields,
  logoFades,
  qrValue,
  recommend,
  safe,
  templates,
  type Info,
} from "./templates";

describe("양면 명함", () => {
  it("300종의 배치·장식·양면 배경 조합이 겹치지 않는다", () => {
    const combinations = templates.map((t) =>
      [
        t.layout,
        t.motif,
        background(t, colors, false),
        background(t, colors, true),
      ].join("-"),
    );
    expect(new Set(combinations).size).toBe(300);
  });
  it("추천은 직무와 업종에 따라 달라지고 전체 목록을 유지한다", () => {
    const cafe = recommend("카페"),
      itTeam = recommend("개발자");
    expect(cafe.ranked[0]).not.toBe(itTeam.ranked[0]);
    expect(cafe.slogan).not.toBe(itTeam.slogan);
    expect(new Set(cafe.ranked).size).toBe(300);
    expect(templates[0].id).toBe(0);
  });
  it("업종 추천은 사선 장식과 포인트 색 전체 배경을 쓰지 않는다", () => {
    for (const job of ["호텔", "카페", "마케팅", "개발", "병원", "기타"]) {
      const [best] = recommend(job).ranked;
      expect(best.motif).not.toBe(7);
      for (const back of [false, true])
        expect(background(best, colors, back)).not.toBe(colors[1]);
    }
  });
  it("로고 색과 가까운 배경에서만 로고를 한 색으로 바꾼다", () => {
    const green: typeof colors = ["#125948", "#434752", "#88929F", "#F5F5F3"];
    const faded = (tone: number, back: boolean) =>
      logoFades(green, background(templates[tone * 50], green, back));
    // 순서: 화이트, 시그니처, 포인트, 파스텔, 잉크, 크림
    expect([0, 1, 2, 3, 4, 5].map((tone) => faded(tone, true))).toEqual([
      true,
      false,
      false,
      true,
      true,
      true,
    ]);
    expect([0, 1, 2, 3, 4, 5].map((tone) => faded(tone, false))).toEqual([
      false,
      true,
      true,
      true,
      false,
      false,
    ]);
  });
  it("사방 5mm 안쪽에 글자가 들어오는지 검사한다", () => {
    expect(safe(60, 60, 990, 518)).toBe(true);
    expect(safe(59, 60, 100, 40)).toBe(false);
    expect(safe(60, 59, 100, 40)).toBe(false);
    expect(safe(60, 60, 991, 40)).toBe(false);
    expect(safe(60, 60, 100, 519)).toBe(false);
  });
  it("QR은 웹, 이메일, 전화 순으로 연결한다", () => {
    const blank = Object.fromEntries(
      Object.keys(fields).map((k) => [k, ""]),
    ) as Info;
    expect(qrValue(blank)).toBe("");
    const info = { ...blank, phone: "01012345678" };
    expect(qrValue(info)).toBe("tel:01012345678");
    info.email = "hello@example.org";
    expect(qrValue(info)).toBe("mailto:hello@example.org");
    info.web = "example.org/test";
    expect(qrValue(info)).toBe("https://example.org/test");
  });
});
