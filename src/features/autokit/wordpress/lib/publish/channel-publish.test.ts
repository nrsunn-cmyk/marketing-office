import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelSchedule, createPost as wordpress } from "./wordpress";
import { createPost as blogger, revertToDraft } from "./blogger";
import { publishThreadsPost } from "@/features/autokit/threads/lib/threads/client";
import { publishInstagramPost } from "@/features/autokit/insta/lib/instagram/publish";

vi.mock("server-only", () => ({}));
afterEach(() => vi.unstubAllGlobals());

const now = Date.parse("2026-12-21T00:00:00Z");
const scheduledAt = "2026-12-22T00:00:00.000Z";
const input = { title: "격리 시험", html: "<p>합성 원고</p>" };
const site = { siteUrl: "https://example.test", username: "fixture", appPassword: "fixture", restStyle: "path" as const };

it("쓰레드는 생성 다음 게시하고 결과 링크를 읽는다", async () => {
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: "container" }))
    .mockResolvedValueOnce(Response.json({ id: "posted" }))
    .mockResolvedValueOnce(Response.json({ permalink: "https://example.test/posted" }));
  vi.stubGlobal("fetch", fetchImpl);
  expect(await publishThreadsPost({ accessToken: "fixture", threadsUserId: "owner", text: input.title }))
    .toEqual({ threadsPostId: "posted", permalink: "https://example.test/posted" });
  expect(fetchImpl.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/v1.0/owner/threads", "/v1.0/owner/threads_publish", "/v1.0/posted"]);
});

it("인스타는 이미지 처리 완료 뒤에만 게시하고 결과 링크를 읽는다", async () => {
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: "container" }))
    .mockResolvedValueOnce(Response.json({ status_code: "FINISHED" }))
    .mockResolvedValueOnce(Response.json({ id: "posted" }))
    .mockResolvedValueOnce(Response.json({ permalink: "https://example.test/posted" }));
  vi.stubGlobal("fetch", fetchImpl);
  const image = { graphBase: "https://example.test", accessToken: "fixture", igUserId: "owner", imageUrl: "https://example.test/sample.jpg", caption: input.title };
  expect(await publishInstagramPost(image)).toEqual({ mediaId: "posted", permalink: "https://example.test/posted" });
  expect(fetchImpl.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/owner/media", "/container", "/owner/media_publish", "/posted"]);
  fetchImpl.mockReset()
    .mockResolvedValueOnce(Response.json({ id: "container" }))
    .mockResolvedValueOnce(Response.json({ status_code: "ERROR" }));
  await expect(publishInstagramPost(image)).rejects.toThrow();
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it("Blogger 예약이 성공하면 저장한 초안에 예약 시각을 지정해 결과를 받는다", async () => {
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: "21", status: "DRAFT" }))
    .mockResolvedValueOnce(Response.json({ id: "21", status: "SCHEDULED", published: scheduledAt }));
  expect(await blogger("fixture", "blog", { ...input, mode: "schedule", scheduledAt }, { fetchImpl, now: () => now }))
    .toMatchObject({ status: "scheduled", remoteId: "21", scheduledAt });
  expect(new URL(fetchImpl.mock.calls[0]?.[0]).searchParams.get("isDraft")).toBe("true");
  expect(new URL(fetchImpl.mock.calls[1]?.[0]).searchParams.get("publishDate")).toBe(scheduledAt);
});

it("워드프레스 즉시 발행과 예약은 각각 올바른 상태와 시각을 요청한다", async () => {
  const fetchImpl = vi.fn(async (_url: string, request?: RequestInit) => {
    const body = JSON.parse(String(request?.body));
    return Response.json({ id: 21, status: body.status, date_gmt: body.date_gmt });
  });
  expect(await wordpress(site, { ...input, mode: "publish" }, { fetchImpl, now: () => now })).toMatchObject({ status: "published", remoteId: "21" });
  const scheduled = await wordpress(site, { ...input, mode: "schedule", scheduledAt }, { fetchImpl, now: () => now });
  expect(scheduled.status).toBe("scheduled");
  expect(Date.parse(scheduled.scheduledAt ?? "")).toBe(Date.parse(scheduledAt));
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it("Blogger 예약 실패 시 초안 번호를 보존하고 새 원고를 다시 보내지 않는다", async () => {
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: "21", status: "DRAFT" }))
    .mockResolvedValueOnce(Response.json({ error: { errors: [{ reason: "forbidden" }] } }, { status: 403 }));
  await expect(blogger("fixture", "blog", { ...input, mode: "schedule", scheduledAt }, { fetchImpl, now: () => now }))
    .rejects.toMatchObject({ code: "forbidden", partial: { status: "draft", remoteId: "21" } });
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(fetchImpl.mock.calls[1]?.[0]).toContain("/posts/21/publish");
});

describe("예약 취소 결과 확인", () => {
  it("Blogger 취소 응답에 상태가 없으면 관리자 조회로 같은 원고의 상태를 확인한다", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "21" }))
      .mockResolvedValueOnce(Response.json({ id: "21", status: "DRAFT" }));
    await expect(revertToDraft("fixture", "blog", "21", { fetchImpl }))
      .resolves.toMatchObject({ status: "draft", remoteId: "21" });
    const [url, request] = fetchImpl.mock.calls[1];
    expect(new URL(url).searchParams.get("view")).toBe("ADMIN");
    expect(request.method).toBe("GET");
  });
  const cases = [
    { name: "워드프레스", cancel: (value: unknown) => cancelSchedule(site, "21", { fetchImpl: async () => Response.json(value) }), draft: "draft", scheduled: "future" },
    { name: "Blogger", cancel: (value: unknown) => revertToDraft("fixture", "blog", "21", { fetchImpl: async () => Response.json(value) }), draft: "DRAFT", scheduled: "SCHEDULED" },
  ];
  it.each(cases)("$name 같은 원고의 초안 전환을 확인한다", async ({ cancel, draft }) => {
    await expect(cancel({ id: "21", status: draft })).resolves.toMatchObject({ status: "draft", remoteId: "21" });
  });
  it.each(cases)("$name 응답이 비거나 초안 전환이 확인되지 않으면 취소 완료로 처리하지 않는다", async ({ cancel, draft, scheduled }) => {
    for (const response of [null, { status: draft }, { id: "22", status: draft }, { id: "21", status: scheduled }]) {
      await expect(cancel(response)).rejects.toMatchObject({ code: "uncertain" });
    }
  });
});
