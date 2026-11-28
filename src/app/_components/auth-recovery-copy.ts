/** 비밀번호 찾기·변경 뒤 안내(UX-SCENARIO-AUDIT-06 A1·A2, AGY 확정 msg_ef5e1d8e8e87·msg_e57e0f13953f) */
export const AUTH_RECOVERY_COPY = {
  resendNote: "메일이 오지 않으면 스팸함을 확인하거나 다시 요청해 주세요.",
  resendLink: "재설정 메일 다시 받기",
  /** 바꾼 직후에도 로그인은 유지된다(updateUser 는 세션을 그대로 둔다) */
  changed: "비밀번호를 변경했습니다. 다음부터 새 비밀번호로 로그인합니다.",
  goWorkspace: "업무실로 가기",
  goAdmin: "관리자 화면으로 가기",
} as const;

/** 변경 뒤 이동 단추: 역할별 첫 화면에 맞춘 이름 */
export function afterChangeLink(home: "/admin" | "/workspace"): { href: string; label: string } {
  return home === "/admin" ? { href: "/admin", label: AUTH_RECOVERY_COPY.goAdmin } : { href: "/workspace", label: AUTH_RECOVERY_COPY.goWorkspace };
}
