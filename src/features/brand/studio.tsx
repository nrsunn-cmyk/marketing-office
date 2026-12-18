"use client";
import { useState } from "react";
import LogoStudio from "./logo";
import CardStudio from "./card";
import { ReferenceInputPanel, emptyBenchmark } from "./reference";
import { saveBrand } from "./storage";
import type { BrandProfile, CardProps } from "./types";
import s from "./studio.module.css";

export default function BrandStudio({initial,projectId}:{initial:BrandProfile|null;projectId?:string}){
  const [profile,setProfile]=useState(initial);
  const [card,setCard]=useState(false);
  const [visited,setVisited]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [logoRef,setLogo]=useState(emptyBenchmark),[cardRef,setCardRef]=useState(emptyBenchmark);
  async function output(make:()=>Promise<{files:File[];archive:File}>,brand?:BrandProfile,onlyDownload=false){
    if(busy)return;
    setBusy(true);setNotice("출력 파일을 만드는 중…");
    try{
      const {download}=await import("./export");
      const {files,archive}=await make();
      download(archive);
      if(brand)setProfile(brand);
      const done=brand ? "로고를 명함에 반영했습니다. " : "";
      if(!projectId || onlyDownload){setNotice(done+"다운로드를 시작했습니다.");return;}
      const form=new FormData();
      if(brand)form.set("profile",JSON.stringify(brand));
      files.forEach(f=>form.append("files",f));
      setNotice(done+"프로젝트 자료실에 저장 중…");
      try {
        await saveBrand(projectId,form);
        setNotice(done+(brand ? "브랜드 프로필, PNG와 가이드 PDF" : "양면 명함 PDF")+"를 프로젝트에 저장했습니다.");
      } catch {setNotice(done+"다운로드는 시작했지만 프로젝트 저장을 마치지 못했습니다. 자료실을 확인해 주세요.");}
    }catch{setNotice("파일을 만들지 못했습니다. 입력과 이미지 형식을 확인해 주세요.");}
    finally{setBusy(false);}
  }
  const onExport:CardProps["onExport"]=(...args)=>output(async()=>(await import("./export")).cardFiles(...args));
  function confirm(p:BrandProfile,only=false){
    return output(async()=>(await import("./export")).brandFiles(p),p,only);
  }
  return <div className={s.studio}>
    <div className={s.tabs} role="group" aria-label="제작 유형">
      <button aria-pressed={!card} onClick={()=>setCard(false)}>로고 제작</button>
      <button aria-pressed={card} onClick={()=>{setVisited(true);setCard(true);}}>명함 제작</button>
      {profile && <button disabled={busy} onClick={()=>confirm(profile,true)}>브랜드 키트 ZIP 받기</button>}
    </div>
    <p role="status">{notice || (card ? (projectId ? "명함을 내보내면 인쇄용 PDF도 프로젝트에 저장됩니다." : "양면 명함을 PDF 또는 PNG로 내려받을 수 있습니다.") : "로고를 확정하면 원본, 파비콘 세트, 브랜드 가이드를 ZIP으로 받습니다.")}</p>
    <div hidden={card}><LogoStudio profile={profile} busy={busy} onConfirm={confirm} benchmark={logoRef} reference={<ReferenceInputPanel value={logoRef} onChange={setLogo}/>}/></div>
    {visited && <div hidden={!card}><CardStudio profile={profile} busy={busy} onExport={onExport} benchmark={cardRef} reference={<ReferenceInputPanel value={cardRef} onChange={setCardRef}/>}/></div>}
  </div>;
}
