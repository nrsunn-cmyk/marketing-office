import { handleReport } from "@/features/autokit/tistory/extension-api";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleReport(request, (await params).id, "input-result");
}
