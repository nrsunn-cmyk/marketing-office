"use server";

import { revalidatePath } from "next/cache";
import { requireProgramAccess } from "@/features/autokit/shared/access";
import { encryptKey } from "@/features/autokit/shared/crypto";
import { createClient } from "@/features/autokit/shared/supabase";
import { newsblurLogin } from "@/features/autokit/threads/lib/ai/collector";

export interface SaveNewsblurAccountState {
  error?: string;
  success?: boolean;
}

export async function saveNewsblurAccountAction(
  _prevState: SaveNewsblurAccountState,
  formData: FormData,
): Promise<SaveNewsblurAccountState> {
  const user = await requireProgramAccess();
  const username = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "").trim();

  if (!username || !password) {
    return { error: "아이디와 비밀번호를 모두 입력해주세요." };
  }

  try {
    // 저장하기 전에 실제로 로그인이 되는지 먼저 확인한다.
    await newsblurLogin(username, password);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "NewsBlur 로그인 확인에 실패했습니다." };
  }

  const supabase = await createClient();
  // AUTOKIT-SHARED-KEYS-01: 모든 관리자 계정이 같이 쓰는 1줄. 다른 관리자가 저장한 줄을 지우고 내 이름으로 쓴다
  await supabase.from("autokit_newsblur_accounts").delete().neq("user_id", user.id);
  const { error } = await supabase
    .from("autokit_newsblur_accounts")
    .upsert({ user_id: user.id, username, password: encryptKey(password, `${user.id}:newsblur_password`) }, { onConflict: "user_id" });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/admin/autokit/threads/candidates");
  return { success: true };
}

export async function deleteNewsblurAccountAction() {
  const user = await requireProgramAccess();
  const supabase = await createClient();

  await supabase.from("autokit_newsblur_accounts").delete().not("user_id", "is", null);

  revalidatePath("/admin/autokit/threads/candidates");
}
