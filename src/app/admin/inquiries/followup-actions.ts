"use server";

import { revalidatePath } from "next/cache";
import { addInquiryNote, deleteInquiryNote, INQUIRY_NOTE_MAX, isIsoDate, normalizeNoteBody, setInquiryNextContact } from "@/features/admin/inquiry-notes";
import type { FormState } from "../../_components/form-state";
import { INQ_COPY } from "./inquiry-copy";

/**
 * ADM-A1: 공개 상담 메모 남기기·다음 연락일 정하기(관리자). 계약 함수(src/features/admin/inquiry-notes.ts)만 부른다.
 * 비관리자·없는 상담은 서버가 NOT_FOUND. 다음 연락일은 화면이 보던 값(expected)과 다르면 CONFLICT → 새로 고침 안내.
 */
export async function addInquiryNoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const inquiryId = String(fd.get("id") ?? "");
  // 줄바꿈 CRLF → LF 로 맞춘 뒤 잰다(입력 칸 maxLength 와 같은 기준, QA-ADM-A1-NOTES-01 D1)
  const body = normalizeNoteBody(String(fd.get("body") ?? ""));
  if (!body) return { errors: { body: "메모 내용을 입력해 주세요." } };
  if ([...body].length > INQUIRY_NOTE_MAX) return { errors: { body: `메모는 ${INQUIRY_NOTE_MAX}자 이하로 입력해 주세요.` } };
  const r = await addInquiryNote({ inquiryId, body });
  if (!r.ok) return r.code === "VALIDATION" ? { errors: { body: r.message } } : { message: r.message };
  revalidatePath("/admin/inquiries");
  return { ok: true, message: INQ_COPY.noteDone };
}

/** 메모 1개 지우기(주인님 결정 2026-11-30). 화면은 2단계 확인 뒤에만 이 동작을 보낸다 */
export async function deleteInquiryNoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await deleteInquiryNote(String(fd.get("noteId") ?? ""));
  if (!r.ok) return { message: r.message };
  revalidatePath("/admin/inquiries");
  return { ok: true, message: INQ_COPY.noteDeleted };
}

export async function setNextContactAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const inquiryId = String(fd.get("id") ?? "");
  const clear = fd.get("clear") === "1";
  const raw = String(fd.get("date") ?? "").trim();
  const expectedRaw = String(fd.get("expected") ?? "").trim();
  const expected = expectedRaw === "" ? null : expectedRaw;
  if (expected !== null && !isIsoDate(expected)) return { message: "날짜 형식이 올바르지 않습니다." };
  if (!clear && !isIsoDate(raw)) return { errors: { date: "날짜를 골라 주세요." } };
  const r = await setInquiryNextContact({ inquiryId, date: clear ? null : raw, expected });
  if (!r.ok) return r.code === "VALIDATION" ? { errors: { date: r.message } } : { message: r.message };
  revalidatePath("/admin/inquiries");
  return { ok: true, message: clear ? INQ_COPY.nextCleared : INQ_COPY.nextDone };
}
