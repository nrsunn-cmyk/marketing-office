// AUTOKIT-CARDNEWS-02: 카드뉴스 → 앱 인스타 글(autokit_insta_posts, post_type card_news) 게시 요청 검사 — 순수 함수(자동 검사용).
// 원본은 cns_insta_posts·카드뉴스 전용 업로드 API 를 썼다. 앱은 피드 글과 같은 이미지 자리(autokit-post-images/{본인}/insta/)와 예약 발행을 쓴다.
import { validateScheduleTime } from "./schedule";

/** 인스타 캐러셀 최대 장수 */
export const MAX_CARDS = 10;
export const MAX_CAPTION = 2200;

export type CardnewsPostRequest = { imageUrls: string[]; caption: string; scheduledAt: string | null };

/**
 * 화면이 보낸 값을 검사한다. 이미지는 본인이 방금 올린 인스타 글 이미지(공개 주소)만 받는다 —
 * 남의 폴더·다른 서버 주소를 인스타에 넘기지 않게. storageOrigin 은 Supabase 주소(NEXT_PUBLIC_SUPABASE_URL)의 origin.
 */
export function buildCardnewsPostRequest(
  input: { imageUrls?: unknown; caption?: unknown; scheduledAt?: unknown },
  userId: string,
  storageOrigin: string,
  now: number = Date.now(),
): { ok: true; value: CardnewsPostRequest } | { ok: false; error: string } {
  const urls = Array.isArray(input.imageUrls) ? input.imageUrls : [];
  if (urls.length === 0) return { ok: false, error: "게시할 카드가 없습니다." };
  if (urls.length > MAX_CARDS) return { ok: false, error: `인스타그램은 한 번에 ${MAX_CARDS}장까지 올릴 수 있습니다.` };
  const own = new RegExp(`^/storage/v1/object/public/autokit-post-images/${userId}/insta/[0-9a-f-]{36}\\.(jpg|png)$`);
  for (const u of urls) {
    let parsed: URL;
    try {
      parsed = new URL(String(u));
    } catch {
      return { ok: false, error: "이미지 주소가 올바르지 않습니다. 다시 시도해 주세요." };
    }
    if (parsed.origin !== storageOrigin || !own.test(parsed.pathname) || parsed.search) return { ok: false, error: "이미지 주소가 올바르지 않습니다. 다시 시도해 주세요." };
  }
  const caption = typeof input.caption === "string" ? input.caption.trim() : "";
  if (!caption) return { ok: false, error: "게시 문구(캡션)를 입력해 주세요." };
  if (caption.length > MAX_CAPTION) return { ok: false, error: `캡션은 ${MAX_CAPTION}자를 넘을 수 없습니다.` };
  if (input.scheduledAt === null || input.scheduledAt === undefined) return { ok: true, value: { imageUrls: urls.map(String), caption, scheduledAt: null } };
  const time = validateScheduleTime(input.scheduledAt, now);
  if (!time.ok) return time;
  return { ok: true, value: { imageUrls: urls.map(String), caption, scheduledAt: time.at.toISOString() } };
}
