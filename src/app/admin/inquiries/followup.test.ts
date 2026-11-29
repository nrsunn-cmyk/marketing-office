import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminPublicInquiry } from "@/features/public-inquiries/contract";

/** ADM-A1 /admin/inquiries 메모·다음 연락일: 서버 동작 입력 검사, 상세 칸 그리기, 「오늘 연락할 상담」 탭(합성 데이터) */
const addMock = vi.fn();
const delNoteMock = vi.fn();
const setMock = vi.fn();
vi.mock("@/features/admin/inquiry-notes", () => ({
  INQUIRY_NOTE_MAX: 1000,
  isIsoDate: (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v),
  normalizeNoteBody: (v: string) => v.replace(/\r\n?/g, "\n").trim(),
  addInquiryNote: (...a: unknown[]) => addMock(...a),
  setInquiryNextContact: (...a: unknown[]) => setMock(...a),
  deleteInquiryNote: (...a: unknown[]) => delNoteMock(...a),
}));
vi.mock("@/features/admin/server", () => ({ isAdmin: async () => true, countAdminNewPublicInquiries: async () => ({ ok: true, data: 0 }) }));
vi.mock("@/features/public-inquiries/server", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../../_components/action-form", async () => {
  const { createElement: h } = await import("react");
  return { ActionForm: ({ submitLabel, children }: { submitLabel: string; children?: unknown }) => h("form", null, children as never, h("button", { type: "submit" }, submitLabel)) };
});
vi.mock("../admin.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("../../ui.module.css", () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const { addInquiryNoteAction, deleteInquiryNoteAction, setNextContactAction } = await import("./followup-actions");
const { InquiryFollowupPanel } = await import("./inquiry-followup");
const { InquiriesView } = await import("./inquiries-view");
const { inquiriesHref } = await import("./inquiries-href");
const { INQ_COPY } = await import("./inquiry-copy");

const ID = "11111111-1111-4111-8111-111111111111";
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const noop = async () => ({});
beforeEach(() => {
  addMock.mockReset();
  setMock.mockReset();
});

describe("서버 동작", () => {
  it("메모: 빈 글·1000자 초과는 칸 오류(계약 함수 안 부름), 성공 안내", async () => {
    expect(await addInquiryNoteAction({}, fd({ id: ID, body: "  " }))).toEqual({ errors: { body: "메모 내용을 입력해 주세요." } });
    expect(await addInquiryNoteAction({}, fd({ id: ID, body: "가".repeat(1001) }))).toEqual({ errors: { body: "메모는 1000자 이하로 입력해 주세요." } });
    expect(addMock).not.toHaveBeenCalled();
    addMock.mockResolvedValue({ ok: true, data: { id: "n", createdAt: "t" } });
    expect(await addInquiryNoteAction({}, fd({ id: ID, body: "통화함" }))).toEqual({ ok: true, message: INQ_COPY.noteDone });
    expect(addMock).toHaveBeenCalledWith({ inquiryId: ID, body: "통화함" });
    // 브라우저 폼은 줄바꿈을 CRLF 로 보낸다: 998자 + 줄바꿈 + 1자 = 1000자로 받아 LF 로 넘긴다(QA-ADM-A1-NOTES-01 D1)
    expect(await addInquiryNoteAction({}, fd({ id: ID, body: `${"가".repeat(998)}\r\n나` }))).toEqual({ ok: true, message: INQ_COPY.noteDone });
    expect(addMock).toHaveBeenLastCalledWith({ inquiryId: ID, body: `${"가".repeat(998)}\n나` });
    addMock.mockResolvedValue({ ok: false, code: "NOT_FOUND", message: "없음" });
    expect(await addInquiryNoteAction({}, fd({ id: ID, body: "a" }))).toEqual({ message: "없음" });
  });
  it("메모 지우기: 성공 안내, 실패는 서버 문구 그대로", async () => {
    delNoteMock.mockResolvedValue({ ok: true, data: { id: "n1", inquiryId: ID } });
    expect(await deleteInquiryNoteAction({}, fd({ noteId: "n1" }))).toEqual({ ok: true, message: INQ_COPY.noteDeleted });
    expect(delNoteMock).toHaveBeenCalledWith("n1");
    delNoteMock.mockResolvedValue({ ok: false, code: "NOT_FOUND", message: "메모를 찾을 수 없습니다. 이미 지워졌을 수 있습니다." });
    expect(await deleteInquiryNoteAction({}, fd({ noteId: "n1" }))).toEqual({ message: "메모를 찾을 수 없습니다. 이미 지워졌을 수 있습니다." });
  });
  it("연락일: 저장은 날짜 필수, 지우기는 clear=1, 화면이 본 값을 expected 로", async () => {
    expect(await setNextContactAction({}, fd({ id: ID, date: "", expected: "" }))).toEqual({ errors: { date: "날짜를 골라 주세요." } });
    expect(setMock).not.toHaveBeenCalled();
    setMock.mockResolvedValue({ ok: true, data: { nextContactOn: "2026-12-01" } });
    expect(await setNextContactAction({}, fd({ id: ID, date: "2026-12-01", expected: "" }))).toEqual({ ok: true, message: INQ_COPY.nextDone });
    expect(setMock).toHaveBeenLastCalledWith({ inquiryId: ID, date: "2026-12-01", expected: null });
    expect(await setNextContactAction({}, fd({ id: ID, clear: "1", expected: "2026-12-01" }))).toEqual({ ok: true, message: INQ_COPY.nextCleared });
    expect(setMock).toHaveBeenLastCalledWith({ inquiryId: ID, date: null, expected: "2026-12-01" });
    setMock.mockResolvedValue({ ok: false, code: "VALIDATION", message: "다음 연락일은 오늘부터 2년 안의 날짜로 골라 주세요." });
    expect(await setNextContactAction({}, fd({ id: ID, date: "2020-01-01", expected: "" }))).toEqual({ errors: { date: "다음 연락일은 오늘부터 2년 안의 날짜로 골라 주세요." } });
    setMock.mockResolvedValue({ ok: false, code: "CONFLICT", message: "충돌" });
    expect(await setNextContactAction({}, fd({ id: ID, date: "2026-12-01", expected: "" }))).toEqual({ message: "충돌" });
  });
});

const panel = (followup: Parameters<typeof InquiryFollowupPanel>[0]["followup"], withDelete = true) =>
  renderToString(createElement(InquiryFollowupPanel, { inquiryId: ID, followup, today: "2026-11-30", noteAction: noop, nextAction: noop, noteDeleteAction: withDelete ? noop : undefined }));

describe("상세 칸", () => {
  it("메모는 최신 순 그대로, 글자는 격리하고 HTML 로 바꾸지 않는다", () => {
    const html = panel({
      nextContactOn: "2026-12-02",
      notes: [
        { id: "n2", body: "<b>굵게</b> https://evil.test", createdAt: "2026-11-30T01:00:00Z", authorEmail: "a@example.test" },
        { id: "n1", body: "첫 메모", createdAt: "2026-11-29T01:00:00Z", authorEmail: null },
      ],
    });
    expect(html).toContain("&lt;b&gt;굵게&lt;/b&gt;");
    expect(html).not.toContain("<a ");
    expect(html.indexOf("굵게")).toBeLessThan(html.indexOf("첫 메모"));
    expect(html).toContain("알 수 없는 관리자");
    expect(html).toContain("<bdi");
    expect(html).toContain(`${INQ_COPY.notesHeading} 2개`);
    expect(html).toContain(INQ_COPY.nextClear);
    expect(html).toContain('min="2026-11-30"');
    expect(html).toContain('value="2026-12-02"');
  });
  it("연락일이 지났으면 「지남」, 날짜 칸은 비운다(오늘 이전은 다시 못 고름). 없으면 지우기 단추 없음", () => {
    const past = panel({ nextContactOn: "2026-11-28", notes: [] });
    expect(past).toContain("2026-11-28 (지남)");
    expect(past).not.toContain('value="2026-11-28" min');
    expect(past).toContain(INQ_COPY.notesEmpty);
    const none = panel({ nextContactOn: null, notes: [] });
    expect(none).toContain(INQ_COPY.nextNone);
    expect(none).not.toContain(INQ_COPY.nextClear);
  });
  it("메모마다 접힌 「삭제」(2단계 확인) 안에 그 메모 id 의 삭제 폼, 동작이 없으면 단추 없음", () => {
    const notes = { nextContactOn: null, notes: [{ id: "n-a", body: "가", createdAt: "2026-11-30T01:00:00Z", authorEmail: null }, { id: "n-b", body: "나", createdAt: "2026-11-29T01:00:00Z", authorEmail: null }] };
    const html = panel(notes);
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(html).not.toMatch(/<details[^>]*\bopen/);
    expect(html).toContain(`<summary>${INQ_COPY.noteDeleteOpen}</summary>`);
    expect(html).toContain(INQ_COPY.noteDeleteConfirm);
    expect(html).toContain('name="noteId" value="n-a"');
    expect(html).toContain('name="noteId" value="n-b"');
    expect(panel(notes, false)).not.toContain("<details");
  });
  it("못 불러오면 오류 안내만", () => {
    expect(panel(null)).toContain(INQ_COPY.followupError);
  });
  it("폼에 key 를 주지 않는다(저장 뒤 성공 안내 유지, DEV-DOCS D3 교훈)", () => {
    expect(readFileSync("src/app/admin/inquiries/inquiry-followup.tsx", "utf8")).not.toMatch(/<ActionForm[^>]*\bkey=/);
  });
});

const row = (x: Partial<AdminPublicInquiry> & Record<string, unknown> = {}) =>
  ({
    id: ID, refCode: "ND-261130-AAAAAA", createdAt: "2026-11-30T03:00:00Z", status: "contacted", companyName: "합성 업체", contactName: "담당",
    phone: "010", services: ["logo"], serviceLabels: ["로고 제작"], otherService: null, message: "m", referenceUrl: null, desiredTimeline: null,
    budgetRange: null, privacyConsentAt: "2026-11-30T03:00:00Z", consentVersion: "v", statusChangedAt: null, updatedAt: "u", ...x,
  }) as AdminPublicInquiry;

describe("오늘 연락할 상담 탭", () => {
  const counts = { new: 1, contacted: 1, quoted: 0, closed: 0 };
  it("주소: due 이면 상태·쪽을 싣지 않는다", () => {
    expect(inquiriesHref({ due: true, status: "new", before: "x|y", id: ID })).toBe(`/admin/inquiries?due=1&id=${ID}`);
    expect(inquiriesHref({ status: "new" })).toBe("/admin/inquiries?status=new");
  });
  it("due 보기: 탭이 켜지고 건수, 줄마다 연락일·메모 수, 고르기 주소에 due 유지", () => {
    const html = renderToString(
      createElement(InquiriesView, {
        counts, rows: [row({ nextContactOn: "2026-11-29", noteCount: 2 })], nextCursor: null, status: null, cursor: null, selectedId: null,
        action: noop, deleteAction: noop, due: true,
      }),
    );
    expect(html).toMatch(new RegExp(`aria-current="page"[^>]*>${INQ_COPY.dueTab}(<!-- -->)? 1건`));
    expect(html).toContain(INQ_COPY.dueLine("2026-11-29", 2));
    expect(html).toContain(`due=1&amp;id=${ID}`);
  });
  it("평소 보기: 탭은 건수 없이 링크만, 빈 due 목록은 안내", () => {
    const html = renderToString(createElement(InquiriesView, { counts, rows: [row()], nextCursor: null, status: null, cursor: null, selectedId: null, action: noop, deleteAction: noop }));
    expect(html).toContain(`href="/admin/inquiries?due=1"`);
    expect(html).not.toContain("연락일 ");
    const empty = renderToString(createElement(InquiriesView, { counts, rows: [], nextCursor: null, status: null, cursor: null, selectedId: null, action: noop, deleteAction: noop, due: true }));
    expect(empty).toContain(INQ_COPY.dueEmpty);
  });
  it("상세 칸: 메모·연락일 부품은 상태 바꾸기 아래, 삭제 위", () => {
    const html = renderToString(
      createElement(InquiriesView, {
        counts, rows: [row()], nextCursor: null, status: null, cursor: null, selectedId: ID, action: noop, deleteAction: noop,
        followup: { nextContactOn: null, notes: [] }, today: "2026-11-30", noteAction: noop, nextAction: noop,
      }),
    );
    const a = html.indexOf(INQ_COPY.statusSubmit);
    const b = html.indexOf(INQ_COPY.nextHeading);
    const c = html.indexOf(INQ_COPY.deleteOpen, b);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });
});
