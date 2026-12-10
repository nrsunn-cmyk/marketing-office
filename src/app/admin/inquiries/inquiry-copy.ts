import { PUBLIC_INQUIRY_STATUSES, PUBLIC_INQUIRY_STATUS_LABELS } from "@/features/public-inquiries/contract";

/**
 * NADAUM-BRAND-CONNECT-01 /admin/inquiries 화면 문구(AGY 확정 msg_ed6cda9e89ef).
 * 상태 이름(신규·연락함·견적 발송·종료)은 Backend r2(df65df6) 계약 상수와 같아 그대로 쓴다.
 */
export const INQ_STATUS_LABEL = PUBLIC_INQUIRY_STATUS_LABELS;
export const INQ_STATUS_ORDER = PUBLIC_INQUIRY_STATUSES;

export const INQ_COPY = {
  title: "공개 상담",
  lead: "홈페이지 상담 폼으로 들어온 신청을 최신 순으로 봅니다. 줄 끝의 「보기」를 누르면 오른쪽에 자세한 내용이 나옵니다.",
  notice: "홈페이지에서 접수된 공개 상담을 확인하고 처리 상태(신규·연락함·견적 발송·종료)를 관리합니다. 모든 열람과 상태 변경은 감사 기록에 남습니다.",
  all: "전체",
  listHeading: "상담 목록",
  detailHeading: "상담 내용",
  empty: "아직 들어온 공개 상담이 없습니다.",
  emptyFiltered: "이 상태의 공개 상담이 없습니다.",
  pickOne: "목록에서 상담을 고르면 자세한 내용과 상태 바꾸기가 여기에 나옵니다.",
  notInPage: "이 쪽 목록에 없는 상담입니다. 목록에서 다시 골라 주세요.",
  loadError: "공개 상담을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
  next: "다음 쪽",
  first: "처음 쪽으로",
  view: "보기",
  statusLabel: "처리 상태",
  statusSubmit: "상태 바꾸기",
  statusPending: "바꾸는 중…",
  statusDone: "처리 상태를 바꿨습니다.",
  urlNote: "고객이 적은 주소입니다. 링크로 열지 말고 주소를 확인한 뒤 직접 입력해 주세요.",
  // NADAUM-INQUIRY-DELETE-FRONT-01 건별 영구 삭제(AGY INQUIRY-ADMIN-DELETE-SPEC-01 3절 확정 문구)
  deleteOpen: "삭제",
  deleteConfirm: "이 상담을 영구 삭제할까요? 삭제 후에는 복구할 수 없습니다.",
  deleteReason: "삭제 사유 (선택 · 예: 고객 삭제 요청)",
  deleteSubmit: "영구 삭제",
  deletePending: "삭제 중...",
  deleteCancel: "취소",
  deleted: (refCode: string) => `상담(${refCode})이 영구 삭제되었습니다.`,
  // ADM-A1 상담 메모·다음 연락일(AGY 문구 PASS msg_363a24cb9163)
  dueTab: "오늘 연락할 상담",
  dueEmpty: "오늘까지 연락할 상담이 없습니다. 상담을 고른 뒤 다음 연락일을 정하면 그날부터 여기에 나옵니다.",
  dueLine: (date: string, notes: number) => `연락일 ${date}${notes ? ` · 메모 ${notes}개` : ""}`,
  nextHeading: "다음 연락일",
  nextLabel: "날짜",
  nextNone: "정해진 다음 연락일이 없습니다.",
  nextNow: (date: string, overdue: boolean) => `${date}${overdue ? " (지남)" : ""}`,
  nextSubmit: "연락일 저장",
  nextPending: "저장 중…",
  nextDone: "다음 연락일을 저장했습니다.",
  nextClear: "연락일 지우기",
  nextClearPending: "지우는 중…",
  nextCleared: "다음 연락일을 지웠습니다.",
  nextHint: "오늘부터 2년 안의 날짜를 고릅니다. 종료가 아닌 상담은 그날부터 「오늘 연락할 상담」에 나옵니다.",
  notesHeading: "상담 메모",
  notesEmpty: "아직 남긴 메모가 없습니다.",
  noteLabel: "새 메모",
  noteHint: (max: number) => `통화 내용·다음 할 일을 적습니다(${max}자 이하). 메모는 고칠 수 없고, 지우면 되돌릴 수 없습니다. 상담을 삭제하면 함께 지워집니다. 비밀번호·인증 코드는 적지 마세요.`,
  noteSubmit: "메모 남기기",
  notePending: "남기는 중…",
  noteDone: "메모를 남겼습니다.",
  noteBy: (email: string | null, at: string) => `${email ?? "알 수 없는 관리자"} · ${at}`,
  // 메모 지우기(주인님 결정 2026-11-30, AGY 문구 확인 전 초안)
  noteDeleteOpen: "삭제",
  noteDeleteConfirm: "이 메모를 지울까요? 지운 뒤에는 되돌릴 수 없습니다.",
  noteDeleteSubmit: "메모 삭제",
  noteDeletePending: "지우는 중…",
  noteDeleted: "메모를 지웠습니다.",
  followupError: "메모·연락일을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
  // ADM-A5 일부 검색·기간(AGY 문구 확정 전 Backend 초안)
  searchHeading: "상담 찾기",
  searchQ: "검색어 (업체명·담당자·접수 번호·전화번호)",
  searchFrom: "접수일 시작",
  searchTo: "접수일 끝",
  searchSubmit: "찾기",
  searchClear: "찾기 지우기",
  searchHint: "전화번호는 숫자 4개 이상이면 하이픈 없이도 찾습니다. 기간은 최대 366일, 끝일을 포함합니다.",
  searchEmpty: "조건에 맞는 공개 상담이 없습니다.",
  searchOn: "찾기 결과입니다. 상태 탭 건수는 전체 기준입니다.",
  // ADM-A2 업무실로 옮기기(주인님 결정 2026-11-30 업무실 하나, AGY 원안 확정 COPY-CONFIRM-BATCH-06)
  convertHeading: "업무실로 옮기기",
  // QA-ADMIN-PURPOSE-01 P1(AGY HANDOFF-FRONT.md 3-2절): 옮기기는 고객 진행 조회와 무관
  convertScope: "내부 제작팀이 작업할 업무실 고객·제작 프로젝트를 만듭니다. 고객 진행 조회(/progress)에는 영향이 없으며, 고객에게는 「② 의뢰 진행」 단계가 보입니다.",
  convertHint: "계약이 되면 이 상담으로 내 업무실에 고객과 고객 프로젝트를 만듭니다. 담당자·연락처·요청 내용은 고객 설명에 복사됩니다. 상담을 나중에 지워도 고객·프로젝트는 남습니다.",
  convertClientName: "고객 이름",
  convertProjectTitle: "프로젝트 제목",
  convertSubmit: "고객·프로젝트 만들기",
  convertPending: "만드는 중…",
  convertDone: "내 업무실에 고객과 프로젝트를 만들었습니다.",
  convertAlready: "이미 옮긴 상담입니다. 처음 만든 고객·프로젝트를 그대로 둡니다.",
  convertedAt: (at: string, by: string | null) => `${at}에 업무실로 옮겼습니다(${by ?? "관리자"}).`,
  convertClientLink: "고객 보기",
  convertProjectLink: "업무실 제작 프로젝트 보기",
  convertLoadError: "옮긴 결과를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
  // CSV 내보내기(주인님 결정 2026-11-30, AGY 원안 확정 COPY-CONFIRM-BATCH-06)
  exportHeading: "CSV 내려받기",
  exportWarn: "이름·연락처·요청 내용이 담긴 개인정보 파일입니다. 업무에만 쓰고 다른 사람에게 보내지 말며, 다 쓰면 지워 주세요. 내려받은 사실(누가·언제·몇 건)은 감사 기록에 남습니다.",
  exportNeedPeriod: "접수일 시작·끝을 골라 찾으면 그 결과를 CSV로 내려받을 수 있습니다(최대 366일, 5000건).",
  exportSubmit: "이 조건으로 CSV 내려받기",
} as const;

/** 삭제 사유 최대 글자 수(Backend deletePublicInquiryAsAdmin·RPC 와 같은 200자) */
export const INQ_DELETE_REASON_MAX = 200;

/** 공개 상담 참조 번호 형식(DB ref_code CHECK 와 같다). 주소로 받은 값을 화면에 그대로 싣지 않으려고 검사한다 */
export const isInquiryRefCode = (v: unknown): v is string => typeof v === "string" && /^ND-[0-9]{6}-[0-9A-F]{6}$/.test(v);
