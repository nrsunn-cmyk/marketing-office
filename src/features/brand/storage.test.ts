import { beforeEach,expect,it,vi } from "vitest";

const mocks=vi.hoisted(()=>({admin:vi.fn(),maybeSingle:vi.fn(),upload:vi.fn(),add:vi.fn(),eq:vi.fn()}));
vi.mock("@/app/admin/admin-parts",()=>({requireAdminOr404:mocks.admin}));
vi.mock("@/server/auth/session",()=>({requireWorkspace:async()=>({workspace:{id:"workspace"}})}));
vi.mock("@/features/assets/server",()=>({addTextAsset:mocks.add,uploadFileAsset:mocks.upload}));
vi.mock("@/server/supabase/server",()=>({createSupabaseServerClient:async()=>({
  from:()=>({select(){return this},eq:mocks.eq.mockReturnThis(),neq(){return this},is(){return this},order(){return this},limit(){return this},maybeSingle:mocks.maybeSingle})
})}));
import {saveBrand,loadBrand} from "./storage";
import {profileTitle} from "./profile";
const projectId="22222222-2222-4222-8222-222222222222";
const profile={name:"나다움",industry:"디자인",mood:"밝음",slogan:"",font:"Pretendard",colors:["#123456","#000000","#654321","#ffffff"],svg:'<svg width="100"><path d="M1 1"/></svg>'};
function form(){
  const f=new FormData();
  f.set("profile",JSON.stringify(profile));
  f.append("files",new File(["test"],"logo.png"));
  f.append("files",new File(["test"],"brand-guide.pdf"));
  return f;
}
beforeEach(()=>{
  vi.resetAllMocks();
  mocks.maybeSingle.mockResolvedValue({data:{id:projectId}});
  mocks.upload.mockResolvedValue({ok:true});
  mocks.add.mockResolvedValue({ok:true});
});
it("관리자와 업무실 프로젝트 검사를 통과한 뒤에만 업로드한다",async()=>{
  mocks.admin.mockRejectedValueOnce(Error("권한 없음"));
  await expect(saveBrand(projectId,form())).rejects.toThrow();
  mocks.maybeSingle.mockResolvedValueOnce({data:null});
  await expect(saveBrand(projectId,form())).rejects.toThrow();
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(mocks.eq).toHaveBeenCalledWith("workspace_id","workspace");
});
it("파일 실패 시 새 프로필을 확정하지 않는다",async()=>{
  mocks.upload.mockResolvedValueOnce({ok:false});
  await expect(saveBrand(projectId,form())).rejects.toThrow();
  expect(mocks.add).not.toHaveBeenCalled();
});
it("프로젝트별 프로필을 기록하고 같은 프로젝트에서 복원한다",async()=>{
  await saveBrand(projectId,form());
  expect(mocks.add).toHaveBeenCalledWith({projectId},profileTitle,expect.any(String));
  expect(JSON.parse(mocks.add.mock.calls[0][2])).toEqual(profile);
  mocks.maybeSingle.mockResolvedValueOnce({data:{id:projectId}}).mockResolvedValueOnce({data:{text_content:JSON.stringify(profile)}});
  expect(await loadBrand(projectId)).toEqual(profile);
  expect(mocks.eq).toHaveBeenCalledWith("project_id",projectId);
});
it("명함 PDF 저장은 로고 프로필을 덮어쓰지 않는다",async()=>{
  const f=new FormData();
  f.append("files",new File(["test"],"bizcard.pdf"));
  await saveBrand(projectId,f);
  expect(mocks.upload).toHaveBeenCalledOnce();
  expect(mocks.add).not.toHaveBeenCalled();
});
