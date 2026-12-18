import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { getSessionState, getWorkspace } from "@/server/auth/session";
import { AdminWorkspaceOverview } from "./workspace-overview";

vi.mock("@/server/auth/session", () => ({ getSessionState: vi.fn(), getWorkspace: vi.fn() }));
vi.mock("@/features/dashboard/server", () => ({}));
vi.mock("@/features/production-overview/server", () => ({}));
vi.mock("@/features/quotes/server", () => ({}));

it("업무실 접근이 허용되지 않은 관리자는 업무실 조회 없이 계정 관리로 안내한다", async () => {
  vi.mocked(getSessionState).mockResolvedValue({ user: null, suspended: false });
  const html = renderToStaticMarkup(await AdminWorkspaceOverview());
  expect(html.match(/<h1[^>]*>관리자 대시보드<\/h1>/g)).toHaveLength(1);
  expect(html).toContain('href="/admin?view=accounts"');
  expect(getWorkspace).not.toHaveBeenCalled();
});

it("허용된 관리자의 업무실이 없으면 처음 설정을 안내한다", async () => {
  vi.mocked(getSessionState).mockResolvedValue({ user: { userId: "a", email: "a@example.test" }, suspended: false });
  vi.mocked(getWorkspace).mockResolvedValue(null);
  expect(renderToStaticMarkup(await AdminWorkspaceOverview())).toContain('href="/setup"');
});
