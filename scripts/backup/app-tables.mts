/**
 * BACKUP-APP-01: app 스키마 표마다 백업에 넣는지, 뺀다면 왜인지 한곳에 적는다(버킷 정책 buckets.mts 와 같은 방식).
 * 새 표가 생겼는데 여기 없으면 백업·검증이 시작 전에 멈춘다. app 스키마는 API 로 볼 수 없어 행 수는 psql 로 센다.
 */

/** 백업에 넣는 표(행 수까지 확인). 고객 개인정보와 관리자 명단이 들어 있다 */
export const APP_TABLES = [
  // 관리자·계정
  "admins",
  "account_suspensions",
  "account_purges",
  "purge_storage_trash",
  // 고객 계정·초대·동의
  "client_accounts",
  "client_account_inquiries",
  "client_account_consents",
  "client_account_log",
  "client_consent_versions",
  "client_consents",
  "client_invites",
  // 공개 상담
  "public_inquiry_consent_versions",
  "public_inquiry_settings",
  "public_inquiry_notes",
  "public_inquiry_followups",
  "public_inquiry_conversions",
  // 고객 진행 화면
  "request_projects",
  "request_project_items",
  "request_project_updates",
  "request_project_uploads",
  "request_project_stage_log",
  "request_project_file_trash",
  "request_item_reviews",
  "request_feedback_comments",
  "request_feedback_log",
  // 공개 사례
  "public_cases",
  "public_case_consent_requests",
  "public_case_consents",
  "public_case_log",
  // 사업자 정보·약관·알림
  "business_info",
  "legal_drafts",
  "notify_settings",
  "notify_outbox",
  // 개발 관리
  "dev_projects",
  "dev_programs",
  "dev_roles",
  "dev_project_members",
  "dev_doc_roots",
  "dev_docs",
  "dev_doc_versions",
  "dev_tasks",
  "dev_task_events",
  "dev_requests",
  "dev_request_events",
  "dev_approval_delivery",
  "dev_idempotency",
] as const;

/** 백업에서 빼는 표와 이유. 내용(행)만 빠진다. 구조는 migration 이 만든다 */
export const APP_TABLES_SKIPPED: Record<string, string> = {
  server_secrets: "비밀값(서명 키). 새 프로젝트에서 migration 이 새로 만들고, 앱 환경 변수를 그 값에 맞춘다",
  channel_secrets: "비밀값(외부 채널 토큰). 복원 뒤 채널을 다시 연결한다",
  account_purge_tokens: "계정 삭제용 일회용 값. 복원 뒤 다시 쓰이면 안 된다",
  p4_channel_proofs: "외부 채널 서명의 일회용 번호(곧 만료). 서명 키가 새로 바뀌어 옛 번호는 쓸 수 없다",
  public_inquiry_nonces: "상담 접수 서명의 일회용 번호(하루 뒤 삭제). 서명 키가 새로 바뀌어 옛 번호는 쓸 수 없다",
  progress_lookup_attempts: "조회 실패 잠금용 임시 기록(하루 뒤 삭제)",
  machine_states: "상태 정의. migration 이 넣는 값이 기준이다",
  state_transitions: "상태 전이 정의. migration 이 넣는 값이 기준이다",
  perm_cleanup_prior: "권한 정리 되돌림 기록. DB 마다 migration 이 그 DB 의 권한을 보고 새로 적는다",
};

export const LIST_APP_TABLES_SQL = "select c.relname from pg_class c where c.relnamespace = 'app'::regnamespace and c.relkind in ('r', 'p') order by 1;";

/** DB 에 있는데 정책에 없는 표가 있으면 멈춘다. 돌려주는 값: DB 에 있고 백업에 넣는 표(APP_TABLES 순서) */
export function checkAppTableCoverage(dbTables: readonly string[]): string[] {
  const unknown = dbTables.filter((t) => !(APP_TABLES as readonly string[]).includes(t) && !Object.hasOwn(APP_TABLES_SKIPPED, t));
  if (unknown.length > 0) {
    throw new Error(`백업 정책에 없는 app 표가 있습니다: ${unknown.join(", ")}. scripts/backup/app-tables.mts 에 넣을지·뺄지와 이유를 적은 뒤 다시 실행하세요.`);
  }
  return APP_TABLES.filter((t) => dbTables.includes(t));
}

/** 덤프에서 뺄 표(supabase db dump -x 인자) */
export const DUMP_EXCLUDE = Object.keys(APP_TABLES_SKIPPED).map((t) => `app.${t}`).join(",");

/** 덤프 옵션이 어긋나 뺀 표의 행이 파일에 들어갔으면 그 표 이름을 돌려준다(비밀값이 백업에 남지 않게 하는 마지막 확인) */
export function excludedTablesInDump(sql: string): string[] {
  return Object.keys(APP_TABLES_SKIPPED).filter((t) => new RegExp(`^(?:INSERT INTO|COPY) "?app"?\\."?${t}"?[ (]`, "m").test(sql));
}

/** 표 이름은 위 목록의 값만 쓴다 */
export const appCountsSql = (tables: readonly string[]) => tables.map((t) => `select '${t}', count(*) from app."${t}"`).join(" union all ") + ";";

export function parseAppCounts(out: string): Record<string, number> {
  return Object.fromEntries(
    out
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => [l.split("|")[0], Number(l.split("|")[1])]),
  );
}

/** 백업의 app 행 수와 지금 DB 비교. appCounts 가 없는 예전 백업은 app 자료가 아예 없으므로 경고한다 */
export function compareAppCounts(backup: Record<string, number> | undefined, now: Record<string, number>): { problems: string[]; warning: string | null } {
  if (!backup) {
    return { problems: [], warning: "경고: app 스키마가 없는 예전 백업입니다. 관리자·고객 계정·동의·상담 진행·공개 사례 자료는 이 백업으로 복원되지 않습니다." };
  }
  const problems: string[] = [];
  for (const [t, n] of Object.entries(backup)) {
    if (!(t in now)) problems.push(`백업에 있던 표가 지금 DB에 없음 app.${t}(백업 ${n}행)`);
    else if (now[t] !== n) problems.push(`행 수 불일치 app.${t}: 백업 ${n} / 복원 ${now[t]}`);
  }
  for (const [t, n] of Object.entries(now)) if (!(t in backup) && n > 0) problems.push(`백업에 없던 표에 행이 있음 app.${t}: ${n}행`);
  return { problems, warning: null };
}

/**
 * 복원 전에 비울 app 표. migration 이 미리 넣은 기본 행(알림 설정·약관 초안·개발 역할 등)이 백업 행과 부딪히지 않게 한다.
 * cascade 를 쓰지 않는다: 목록 밖 표(상태 정의·비밀값)까지 조용히 비우느니 멈추는 편이 낫다.
 */
export const truncateAppSql = (appCounts: Record<string, number> | undefined) => {
  const tables = checkAppTableCoverage(Object.keys(appCounts ?? {}));
  return tables.length ? `truncate table ${tables.map((t) => `app."${t}"`).join(", ")};` : "";
};
