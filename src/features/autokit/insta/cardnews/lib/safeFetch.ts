import "server-only";

// 복사본이 따로 낡지 않게 티스토리와 같은 주소 검사를 쓴다(CARDNEWS-FETCH-GUARD-01).
export { assertPublicUrl, BlockedUrlError, safeFetch } from "@/features/autokit/tistory/utils/safeFetch";
