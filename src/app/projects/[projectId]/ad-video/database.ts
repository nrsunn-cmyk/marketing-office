import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/server/supabase/database.types";
import { createSupabaseServerClient } from "@/server/supabase/server";

export type Progress = {
  stage: number;
  state: string;
  latest_version_no: number | null;
  reviewed_at: string | null;
};
export type Version = { id: string; ad_video_id: string; stage: number; version_no: number; kind: string; payload: Json };
type Relation<Row> = { Row: Row; Insert: never; Update: never; Relationships: [] };
type Rpc<Args, Returns> = { Args: Args; Returns: Returns };
type Public = Database["public"];
type AdVideoDatabase = {
  public: Omit<Public, "Tables" | "Functions" | "Views"> & {
    Tables: Public["Tables"] & {
      ad_video_projects: Relation<{ id: string; project_id: string; title: string; status: string }>;
      ad_video_stage_versions: Relation<Version>;
    };
    Views: Public["Views"] & { ad_video_progress: Relation<Progress & { ad_video_id: string }> };
    Functions: Public["Functions"] & {
      create_ad_video_project: Rpc<{ p_project_id: string; p_title: string }, string>;
      save_ad_video_stage: Rpc<{ p_ad_video_id: string; p_stage: number; p_kind: string; p_payload: Json; p_base_version_no: number }, number>;
      skip_ad_video_stage: Rpc<{ p_ad_video_id: string; p_stage: number; p_reason: string; p_base_version_no: number }, number>;
      review_ad_video_stage: Rpc<{ p_version_id: string; p_decision: string; p_checklist: Json }, string>;
    };
  };
};

// 광고 영상 마이그레이션의 타입을 분리해 기존 생성 타입과 함께 쓴다.
export async function adVideoDatabase() {
  return await createSupabaseServerClient() as unknown as SupabaseClient<AdVideoDatabase>;
}
