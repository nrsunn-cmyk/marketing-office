import "server-only";
// 원본: 이 사이트에 가입·로그인한 사람은 모두 사용. 앱: 관리자만(공용 접근 확인, 비관리자는 404).
export { checkProgramAccessApi, requireProgramAccess } from "@/features/autokit/shared/access";
