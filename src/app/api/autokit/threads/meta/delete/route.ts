import { randomUUID } from "node:crypto";
import { siteUrl } from "@/server/env";
import { deleteBySignedRequest } from "@/features/autokit/threads/lib/threads/signedRequest";

/** Meta 「삭제 콜백」: 연결 정보를 지우고 Meta 가 요구하는 확인 주소·번호로 답한다. */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const n = await deleteBySignedRequest(form?.get("signed_request")?.toString() ?? null);
  if (n === null) return Response.json({ error: "invalid signed_request" }, { status: 400 });
  const code = randomUUID().replaceAll("-", "").slice(0, 16);
  return Response.json({ url: `${siteUrl()}/api/autokit/threads/meta/delete`, confirmation_code: code });
}

/** 확인 주소: 누구나 볼 수 있는 안내(개인 정보 없음) */
export async function GET() {
  return new Response("Threads 연동 데이터 삭제 요청을 받았습니다. 확인된 연결 정보는 바로 지워집니다.", { headers: { "content-type": "text/plain; charset=utf-8" } });
}
