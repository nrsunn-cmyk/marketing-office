import { expect, it } from "vitest";
import { expiredUnreferenced } from "./postImageCleanup";

it("30일 지났고 어떤 글도 안 쓰는 이미지만 지운다", () => {
  const now = Date.parse("2026-12-10"), old = "2026-10-01", url = (p: string) => `https://x/storage/v1/object/public/autokit-post-images/${p}`;
  const files = [{ path: "u/old.png", createdAt: old }, { path: "u/used.png", createdAt: old }, { path: "u/new.png", createdAt: "2026-12-09" }, { path: "u/unknown.png", createdAt: null }];
  expect(expiredUnreferenced(files, [`https://other/a.png, ${url("u/used.png")}`, null], now)).toEqual(["u/old.png"]);
});
