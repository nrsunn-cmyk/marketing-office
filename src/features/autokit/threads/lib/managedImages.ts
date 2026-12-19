import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

export const THREADS_IMAGE_BUCKET = "autokit-post-images";

export async function registerThreadsImage(client: SupabaseClient, userId: string, extension: "jpg" | "png") {
  const path = userId + "/threads/" + crypto.randomUUID() + "." + extension;
  const { error } = await client.rpc("autokit_threads_image_register", { p_path: path });
  if (error) throw new Error("이미지 업로드를 준비하지 못했습니다.");
  return path;
}
