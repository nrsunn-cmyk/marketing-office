import "server-only";
import { createClient } from "@/features/autokit/shared/supabase";
import type { ThreadsCategory } from "@/features/autokit/threads/types/post";

export async function getThreadsCategories(userId: string): Promise<ThreadsCategory[]> {
  const { data } = await (await createClient()).from("autokit_threads_categories").select("*").eq("user_id", userId).order("sort_order", { ascending: true });
  return (data ?? []) as ThreadsCategory[];
}
