import "server-only";
import { siteUrl } from "@/server/env";

/** Meta 앱에 등록할 주소들 */
export const threadsUrls = () => ({
  host: new URL(siteUrl()).host,
  callback: `${siteUrl()}/admin/autokit/threads/api/threads/callback`,
  uninstall: `${siteUrl()}/api/autokit/threads/meta/uninstall`,
  delete: `${siteUrl()}/api/autokit/threads/meta/delete`,
});

export const OAUTH_STATE_COOKIE = "autokit_threads_state";
