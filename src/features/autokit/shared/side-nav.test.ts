import { describe, expect, it } from "vitest";
import { isActivePath } from "./side-nav";

describe("자동화 도구 왼쪽 메뉴 활성 판정", () => {
  const posts = { href: "/admin/autokit/threads/posts", label: "게시글 관리" };
  const home = { href: "/admin/autokit/video", label: "홈", exact: true };

  it("같은 주소와 하위 화면에서 켜진다", () => {
    expect(isActivePath("/admin/autokit/threads/posts", posts)).toBe(true);
    expect(isActivePath("/admin/autokit/threads/posts/new", posts)).toBe(true);
  });
  it("이름만 비슷한 주소에서는 켜지지 않는다", () => {
    expect(isActivePath("/admin/autokit/threads/postsx", posts)).toBe(false);
  });
  it("exact 항목은 하위 화면에서 꺼진다", () => {
    expect(isActivePath("/admin/autokit/video", home)).toBe(true);
    expect(isActivePath("/admin/autokit/video/search", home)).toBe(false);
  });
  it("주소 없는 단계 안내는 켜지지 않는다", () => {
    expect(isActivePath("/admin/autokit/audio", { label: "오디오 파일 등록", step: 1 })).toBe(false);
  });
});
