import { deleteBySignedRequest } from "@/features/autokit/threads/lib/threads/signedRequest";

/** Meta 「제거 콜백」: Threads 에서 앱을 제거하면 그 연결을 지운다. */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const n = await deleteBySignedRequest(form?.get("signed_request")?.toString() ?? null);
  return n === null ? Response.json({ error: "invalid signed_request" }, { status: 400 }) : Response.json({ success: true });
}
