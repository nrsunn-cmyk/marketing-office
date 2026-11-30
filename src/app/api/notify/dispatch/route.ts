import { connection } from "next/server";
import { dispatchNotifications } from "@/features/notifications/dispatch";

/**
 * ADM-A3 알림 다시 보내기 주기 호출(예: Vercel Cron). 머리글 Authorization: Bearer <CRON_SECRET> 이 맞을 때만.
 * CRON_SECRET 이 없으면 이 주소는 없는 것처럼 404. 응답에는 개수만(받는 사람·내용 없음).
 */
export async function GET(request: Request) {
  await connection();
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Not Found", { status: 404 });
  const r = await dispatchNotifications();
  return Response.json(r, { headers: { "cache-control": "no-store" } });
}
