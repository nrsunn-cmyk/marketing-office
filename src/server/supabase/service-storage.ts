import "server-only";

/**
 * CLIENT-PROGRESS-01 고객 파일 받기 전용 서버 저장소 연결(관리자 키). Tester 결함 msg_daed926bd026 수정안.
 *
 * ⚠ 앱 규칙 C05: 관리자 키(SUPABASE_SECRET_KEY)는 운영 스크립트에서만 쓰고 앱 코드에서 쓰지 않는다.
 *   이 파일은 그 규칙의 **예외 후보**다. 주인님이 예외를 허용하기 전에는 꺼져 있다:
 *   CLIENT_PROGRESS_FILE_LINKS=on 과 SUPABASE_SECRET_KEY 가 둘 다 있을 때만 연결을 만든다. 아니면 null(고객 파일 받기 = 사용할 수 없음).
 * 쓰임은 하나뿐: DB(접수번호 public_progress_file_grant, 고객 계정 client_progress_file)가 고객·자료를 확인한 경로 하나에 짧은 서명 링크를 만드는 것.
 * 다른 기능에서 이 연결을 가져다 쓰지 않는다(저장소 외 DB 읽기·쓰기 금지).
 */
export type ServiceSignedUrl = (bucket: string, path: string, seconds: number) => Promise<string | null>;

export async function serviceSignedUrlMaker(): Promise<ServiceSignedUrl | null> {
  if (process.env.CLIENT_PROGRESS_FILE_LINKS?.trim() !== "on") return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) return null;
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return async (bucket, path, seconds) => {
    const s = await sb.storage.from(bucket).createSignedUrl(path, seconds, { download: true });
    return s.error || !s.data ? null : s.data.signedUrl;
  };
}
