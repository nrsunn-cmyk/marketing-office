"use server";

import { requireProgramAccess } from "./access";
import { createClient } from "./supabase";
import { registerThreadsImage } from "@/features/autokit/threads/lib/managedImages";

const EXT: Record<string, "jpg" | "png"> = { "image/jpeg": "jpg", "image/png": "png" };

/** 글 이미지 직접 올리기: 파일은 브라우저가 저장소로 바로 보내고 서버는 1회용 주소만 만든다(서버 본문 크기 제한 회피). */
export async function createPostImageUpload(mime: string, folder?: "insta" | "blog" | "tistory"): Promise<{ uploadUrl: string; publicUrl: string } | { error: string }> {
  const user = await requireProgramAccess();
  const ext = EXT[mime];
  if (!ext) return { error: "JPG·PNG 이미지만 올릴 수 있습니다." };
  const client = await createClient();
  const bucket = client.storage.from("autokit-post-images");
  let path: string;
  try {
    path = folder === "insta" || folder === "blog" || folder === "tistory"
      ? [user.id, folder, crypto.randomUUID() + "." + ext].join("/")
      : await registerThreadsImage(client, user.id, ext);
  } catch {
    return { error: "이미지 올리기를 시작하지 못했습니다." };
  }
  const { data, error } = await bucket.createSignedUploadUrl(path);
  if (error) return { error: "이미지 올리기를 시작하지 못했습니다." };
  return { uploadUrl: data.signedUrl, publicUrl: bucket.getPublicUrl(path).data.publicUrl };
}
