"use server";
import { z } from "zod";
import { requireAdminOr404 } from "@/app/admin/admin-parts";
import { requireWorkspace } from "@/server/auth/session";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { addTextAsset, uploadFileAsset } from "@/features/assets/server";
import { profileSchema, profileTitle } from "./profile";

async function access(projectId:string) {
  await requireAdminOr404();
  z.uuid().parse(projectId);
  const {workspace}=await requireWorkspace();
  const db=await createSupabaseServerClient();
  const {data,error}=await db.from("projects").select("id").eq("workspace_id",workspace.id).eq("id",projectId).neq("status","archived").maybeSingle();
  if(error || !data) throw new Error("프로젝트를 확인해 주세요.");
  return {db,workspace};
}
export async function loadBrand(projectId:string) {
  const {db,workspace}=await access(projectId);
  const {data,error}=await db.from("source_assets").select("text_content").eq("workspace_id",workspace.id)
    .eq("project_id",projectId).eq("kind","text").eq("file_name",profileTitle).is("deleted_at",null)
    .order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(error) throw new Error("브랜드 프로필 조회 실패");
  if(!data?.text_content) return null;
  try { return profileSchema.parse(JSON.parse(data.text_content)); } catch { return null; }
}
export async function saveBrand(projectId:string,form:FormData) {
  await access(projectId);
  const raw=form.get("profile");
  const profile=typeof raw==="string" ? profileSchema.parse(JSON.parse(raw)) : null;
  const files=form.getAll("files");
  const names=profile ? ["logo.png","brand-guide.pdf"] : ["bizcard.pdf"];
  if(files.length!==names.length || files.some((f,i)=>!(f instanceof File) || f.name!==names[i] || !f.size || f.size>4000000)) throw new Error("출력 파일을 확인해 주세요.");
  for(const file of files) {
    const result=await uploadFileAsset({projectId},file as File);
    if(!result.ok) throw new Error("자료실 저장 실패");
  }
  if(profile && !(await addTextAsset({projectId},profileTitle,JSON.stringify(profile))).ok) throw new Error("프로필 저장 실패");
}
