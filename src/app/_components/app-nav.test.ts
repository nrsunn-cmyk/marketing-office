import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { isAdmin } from "@/features/admin/server";
import { AppNav } from "./app-nav";

vi.mock("@/features/admin/server", () => ({ isAdmin: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/workspace" }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));

async function renderNav(showDevelopmentDocs: boolean) {
  const stream = await renderToReadableStream(createElement(AppNav, { showDevelopmentDocs }));
  await stream.allReady;
  return new Response(stream).text();
}

it("업무실에서는 관리자에게만 개발 문서 관리 메뉴를 표시한다", async () => {
  vi.mocked(isAdmin).mockResolvedValue(false);
  expect(await renderNav(true)).not.toContain('href="/admin/dev-docs"');

  vi.mocked(isAdmin).mockResolvedValue(true);
  const html = await renderNav(true);
  expect(html).toContain('href="/admin/dev-docs"');
  expect(html).toContain("개발 문서 관리");
  expect(await renderNav(false)).not.toContain('href="/admin/dev-docs"');
});
