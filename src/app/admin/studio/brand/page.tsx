import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AppNav } from "../../../_components/app-nav";
import { requireAdminOr404, adminMetadata } from "../../admin-parts";
import { listProjects } from "@/features/projects/server";
import { getTaskDetail } from "@/features/tasks/server";
import { loadBrand } from "@/features/brand/storage";
import BrandStudio from "@/features/brand/studio";
import ui from "../../../ui.module.css";

export function generateMetadata() { return adminMetadata("로고 및 명함 제작"); }
type Props = {searchParams:Promise<Record<string,string|string[]|undefined>>};
export default function Page(props:Props) {
  return <><AppNav adminConsole/><main className={ui.page}>
    <Suspense fallback={<p role="status">브랜드 자료를 불러오는 중…</p>}><Content {...props}/></Suspense>
  </main></>;
}
async function Content({searchParams}:Props) {
  await requireAdminOr404();
  const parsed = z.object({project:z.uuid().optional(),task:z.uuid().optional()}).safeParse(await searchParams);
  if (!parsed.success) notFound();
  const {project,task}=parsed.data;
  const owner=task ? (await getTaskDetail(task))?.project.id : undefined;
  if (task && (!owner || (project && owner!==project))) notFound();
  const projects=(await listProjects()).filter(p=>p.status!=="archived");
  const id=project ?? owner ?? projects[0]?.id;
  if (id && !projects.some(p=>p.id===id)) notFound();
  return <>
    <h1>로고 및 명함 제작</h1>
    {id ? <form action="/admin/studio/brand" className={ui.row} key={id}>
      <label>저장할 프로젝트 <select name="project" defaultValue={id}>
        {projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
      </select></label><button className={ui.button}>불러오기</button>
    </form> : <p>프로젝트가 없어 다운로드만 가능합니다. 저장하려면 <Link href="/projects">프로젝트를 등록하세요.</Link></p>}
    <BrandStudio key={id ?? "preview"} projectId={id} initial={id ? await loadBrand(id) : null}/>
  </>;
}
