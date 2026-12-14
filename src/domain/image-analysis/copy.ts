/** 화면 문구(브라우저 묶음에 들어가므로 zod 등 무거운 모듈을 import 하지 않는다 — client-imports 시험) */
/**
 * IMAGE-ANALYSIS-CONSENT-01(주인님 B-4 1안 승인 2026-12-11): 분석 전 확인. 화면 칸과 서버 검증에 같은 문구를 쓴다.
 * 기록: 서버가 확인 없이는 예약하지 않으므로, 분석 기록(image_analysis_runs)의 created_by·created_at 이 곧 확인한 사람·시각이다.
 */
// 문구: AGY IMAGE-ANALYSIS-CONSENT-01 v2(Plan/AGY-Operations-20261211, 브랜드 규칙 전송·EXIF 반영, Codex-master msg_e7805150810e)
export const IMAGE_ANALYSIS_CONSENT_LABEL = "[필수] 이미지(위치·기기정보 포함)와 브랜드 규칙에 개인정보가 없거나, 외부 AI 분석에 대한 고객 동의를 받았습니다.";
export const IMAGE_ANALYSIS_CONSENT_HINT = "위 항목을 확인해 체크하면 분석을 시작할 수 있습니다.";
export const IMAGE_ANALYSIS_CONSENT_REQUIRED = "분석을 실행하려면 개인정보 미포함 또는 고객 동의 확인에 체크해 주세요.";
export const IMAGE_ANALYSIS_SEND_NOTICE = "선택한 이미지와 연결된 브랜드 규칙(최대 2,000자)이 외부 AI 서비스로 함께 전송됩니다. 하루 20회·월간 AI 비용 상한 안에서 이용할 수 있습니다.";
export const IMAGE_ANALYSIS_PRIVACY_NOTICE = "이미지 파일의 촬영 위치·기기정보(EXIF)나 브랜드 규칙에 적은 내용이 함께 전송될 수 있으므로, 개인정보가 없거나 고객 동의를 받은 경우에만 실행해 주세요.";
