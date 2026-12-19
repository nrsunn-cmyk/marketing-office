"use server";

import { revalidatePath } from "next/cache";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { createClient } from "@/features/autokit/shared/supabase";
import { deleteManagedThreadsImage } from "@/features/autokit/threads/lib/deleteManagedImage";
import { THREADS_IMAGE_BUCKET } from "@/features/autokit/threads/lib/managedImages";

export async function deleteThreadsImageAction(_previousMessage: string, form: FormData): Promise<string> {
  const user = await requireProgramAccess();
  const path = form.get("path");
  if (typeof path !== "string" || !path.startsWith(user.id + "/threads/") || form.get("confirm") !== "on") {
    return "내 이미지인지 확인하고 외부에서 사용하지 않는 경우에만 삭제를 확인해 주세요.";
  }
  const client = await createClient();
  try {
    const result = await deleteManagedThreadsImage({
      begin: async () => {
        const { data, error } = await client.rpc("autokit_threads_image_begin_delete", { p_path: path, p_confirmed: true });
        if (error) throw error;
        return data;
      },
      finish: async () => {
        const { data, error } = await client.rpc("autokit_threads_image_finish_delete", { p_path: path });
        if (error) throw error;
        return data === true;
      },
      remove: async () => {
        const { error } = await client.storage.from(THREADS_IMAGE_BUCKET).remove([path]);
        if (error) throw error;
      },
    });
    revalidatePath("/admin/autokit/threads/posts");
    if (result === "deleted") return "이미지를 삭제했습니다.";
    if (result === "blocked") return "삭제할 수 없습니다. 글의 참조가 남았거나 이미지 보관 상태가 바뀌었습니다.";
  } catch {
    revalidatePath("/admin/autokit/threads/posts");
  }
  return "삭제를 마치지 못했습니다. 목록을 새로 고친 뒤 다시 시도해 주세요.";
}
