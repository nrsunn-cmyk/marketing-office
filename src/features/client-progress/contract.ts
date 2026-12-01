/**
 * CLIENT-PROGRESS-01 고객 신청 프로젝트 계약(관리자 화면·고객 화면·서버 공용, 서버 전용 코드 없음).
 * 원본: migration 20261201004000_client_progress.sql. 플랜: Plan/Claude-Backend-20261201/CLIENT-PROGRESS-PLAN-01.md
 */

/** 7단계 + 진행 종료. 순서가 화면 진행 막대 순서다 */
export const STAGES = ["received", "consulting", "quoted", "contracted", "in_progress", "review", "completed"] as const;
export type MainStage = (typeof STAGES)[number];
export type Stage = MainStage | "stopped";
export const STAGE_LABELS: Record<Stage, string> = {
  received: "신청 접수",
  consulting: "상담 중",
  quoted: "견적 안내",
  contracted: "계약",
  in_progress: "작업 중",
  review: "검수·수정",
  completed: "완료",
  stopped: "진행 종료",
};
export const isStage = (v: unknown): v is Stage => typeof v === "string" && (v === "stopped" || (STAGES as readonly string[]).includes(v));
export const isMainStage = (v: unknown): v is MainStage => typeof v === "string" && (STAGES as readonly string[]).includes(v);
/** 1~7(진행 종료는 0) */
export const stageRank = (s: Stage): number => (s === "stopped" ? 0 : STAGES.indexOf(s) + 1);
export function nextStage(s: Stage): MainStage | null {
  if (s === "stopped" || s === "completed") return null;
  return STAGES[STAGES.indexOf(s) + 1] ?? null;
}

/** 프로젝트 종류(고객이 신청한 결과물) */
export const PROJECT_KINDS = ["website", "program", "app", "image", "video", "music", "sns", "other"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];
export const PROJECT_KIND_LABELS: Record<ProjectKind, string> = {
  website: "웹사이트",
  program: "프로그램",
  app: "앱",
  image: "이미지·디자인",
  video: "영상",
  music: "음악",
  sns: "SNS 콘텐츠",
  other: "기타",
};
export const isProjectKind = (v: unknown): v is ProjectKind => typeof v === "string" && (PROJECT_KINDS as readonly string[]).includes(v);

/** 자료함 종류 */
export const ITEM_KINDS = ["required_doc", "image", "deliverable", "other"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const ITEM_KIND_LABELS: Record<ItemKind, string> = { required_doc: "필요 문서", image: "이미지", deliverable: "작업 결과물", other: "기타" };
export const isItemKind = (v: unknown): v is ItemKind => typeof v === "string" && (ITEM_KINDS as readonly string[]).includes(v);

/** 필요 문서 상태 */
export const DOC_STATUSES = ["requested", "received", "checked"] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];
export const DOC_STATUS_LABELS: Record<DocStatus, string> = { requested: "요청함", received: "받음", checked: "확인함" };
export const isDocStatus = (v: unknown): v is DocStatus => typeof v === "string" && (DOC_STATUSES as readonly string[]).includes(v);

/** 길이 한도(DB 와 같다) */
export const LIMITS = { projectTitle: 80, itemTitle: 120, itemDescription: 2000, linkUrl: 2000, updateTitle: 120, updateBody: 4000, stageNote: 500, updateItems: 20 } as const;

/** 고객 조회 입력 형식 */
export const REF_CODE_RE = /^ND-[0-9]{6}-[0-9A-F]{6}$/;
export const PHONE_LAST4_RE = /^[0-9]{4}$/;

/** P5 자료함 파일: 버킷 client-progress 와 같은 형식·크기(DB app.client_progress_mime_ok). SVG·HTML 등 실행 가능 형식은 없다 */
export const UPLOAD_MIMES = [
  "image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "application/zip", "text/plain",
  "video/mp4", "audio/mpeg", "audio/wav", "audio/mp4",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/x-hwp", "application/haansofthwp", "application/vnd.hancom.hwpx",
] as const;
export const UPLOAD_MAX_BYTES = 52428800;
export const isUploadMime = (v: unknown): v is (typeof UPLOAD_MIMES)[number] => typeof v === "string" && (UPLOAD_MIMES as readonly string[]).includes(v);
/** 파일 선택 창 accept 값 */
export const UPLOAD_ACCEPT = [...UPLOAD_MIMES, ".hwp", ".hwpx"].join(",");

/** 형식 ↔ 확장자 짝(DB app.client_progress_ext_ok 와 같다). 파일 이름 확장자가 이 목록에 있어야 올릴 수 있다 */
export const UPLOAD_MIME_EXTENSIONS: Record<(typeof UPLOAD_MIMES)[number], readonly string[]> = {
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "application/pdf": ["pdf"],
  "application/zip": ["zip"],
  "text/plain": ["txt"],
  "video/mp4": ["mp4"],
  "audio/mpeg": ["mp3"],
  "audio/wav": ["wav"],
  "audio/mp4": ["m4a"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ["pptx"],
  "application/x-hwp": ["hwp"],
  "application/haansofthwp": ["hwp"],
  "application/vnd.hancom.hwpx": ["hwpx"],
};
export function uploadExtensionOk(mime: string, fileName: string): boolean {
  if (!isUploadMime(mime)) return false;
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(fileName)?.[1]?.toLowerCase();
  return !!ext && UPLOAD_MIME_EXTENSIONS[mime].includes(ext);
}
