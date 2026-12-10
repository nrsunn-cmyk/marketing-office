/**
 * ADMIN-IA-IMPL-01 의뢰 진행 → 업무실 제작 작업 다리(Backend ADMIN-IA-LINK-01: DB 변경 없이 상담 전환 기록을 읽는다).
 * 상담당 제작 프로젝트가 하나라 같은 상담의 의뢰 여럿이 같은 곳으로 가는 것은 정상이다.
 */
type Conversion =
  { ok: true; data: { projectId: string } | null } | { ok: false };

export type WorkLink =
  { kind: "open"; href: string } | { kind: "notYet"; href: string } | null;

/** 옮겼으면 제작 프로젝트로, 안 옮겼으면 상담 화면으로 안내, 못 읽었으면 링크 없음 */
export function workLinkOf(r: Conversion, inquiryId: string): WorkLink {
  if (!r.ok) return null;
  if (r.data)
    return {
      kind: "open",
      href: `/projects/${encodeURIComponent(r.data.projectId)}`,
    };
  return {
    kind: "notYet",
    href: `/admin/inquiries?id=${encodeURIComponent(inquiryId)}`,
  };
}
