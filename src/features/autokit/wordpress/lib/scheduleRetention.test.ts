import { expect, it } from "vitest";
import { scheduleRetentionLimit } from "./scheduleRetention";

it("기존 워드프레스 원고의 만료값을 예약 상한으로 사용하지 않는다", () => {
  expect(scheduleRetentionLimit("wordpress", "2026-12-01T00:00:00Z")).toBeUndefined();
});

it("Blogger 예약 상한은 기존처럼 만료 하루 전이다", () => {
  expect(scheduleRetentionLimit("blogger", "2026-12-01T00:00:00Z")).toBe(Date.parse("2026-11-30T00:00:00Z"));
  expect(scheduleRetentionLimit("blogger", null)).toBeUndefined();
});
