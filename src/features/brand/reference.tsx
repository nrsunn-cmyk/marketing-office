"use client";
import { useRef, useState } from "react";
import { checkDetailPageCapture } from "@/features/detail-page/reference";
import { inspectUrl } from "./reference-action";
import type { Benchmark } from "./types";
import s from "./studio.module.css";

const presets=["뷰티 · 고급스러운 여백","카페 · 따뜻한 자연색","IT · 선명한 기하학","의료 · 부드러운 신뢰감","디자인 · 대담한 타이포"];
export const emptyBenchmark:Benchmark={preset:"",url:"",structure:"",direction:"",insights:[]};
async function analyze(file:File){
  if(/\.txt$/i.test(file.name)){
    if(file.size>16000) throw Error("텍스트는 16KB 이하로 선택하세요.");
    return {structure:(await file.text()).slice(0,2000),insights:[]};
  }
  const check=await checkDetailPageCapture(file);
  if(!check.ok) throw Error(check.message);
  const image=await createImageBitmap(file,{resizeWidth:48,resizeHeight:48});
  const canvas=document.createElement("canvas");canvas.width=canvas.height=48;
  const ctx=canvas.getContext("2d")!;
  ctx.fillStyle="#fff";ctx.fillRect(0,0,48,48);ctx.drawImage(image,0,0);image.close();
  const {data}=ctx.getImageData(0,0,48,48);
  let warmth=0,light=0,edge=0,prev=0;
  for(let i=0;i<data.length;i+=4){
    const l=(data[i]+data[i+1]+data[i+2])/3;
    warmth+=data[i]-data[i+2];light+=l;edge+=Math.abs(l-prev);prev=l;
  }
  return {insights:[warmth>10000?"따뜻한 계열":warmth< -10000?"차분한 한색 계열":"중성 색조",light>360000?"밝고 넓은 여백":"짙은 배경과 선명한 대비",edge>45000?"대담한 글자 위계":"부드러운 흐름"]};
}
export function ReferenceInputPanel({value,onChange}:{value:Benchmark;onChange:(v:Benchmark)=>void}){
  const [image,setImage]=useState<string[]>([]),[link,setLink]=useState<string[]>([]);
  const [status,setStatus]=useState("");
  const request=useRef(0),latest=useRef(value);
  function update(change:Partial<Benchmark>,a=image,b=link){
    const next={...latest.current,...change};
    const text=[next.preset,next.structure,next.direction,...a,...b].join(" ").trim();
    next.insights=text ? [...a,...b,
      /미니멀|여백|간결|차분/.test(text)?"넓은 여백과 간결한 배치":"중심 요소에 시선 집중",
      /따뜻|자연|유기/.test(text)?"따뜻한 자연색":/고급|우아/.test(text)?"고급스러운 저채도":"선명한 강조색",
      /굵|대담|강렬/.test(text)?"대담한 제목":"부드러운 글자 위계",
      /영상|리듬|속도/.test(text)?"짧게 이어지는 시선 흐름":"정보 간격을 일정하게"] : [];
    latest.current=next;onChange(next);
  }
  return <fieldset className={s.reference}>
    <legend>참고 레퍼런스 설정 · 선택</legend>
    <label>업종별 프리셋<select value={value.preset} onChange={e=>update({preset:e.target.value})}>
      <option value="">기본 가이드 사용</option>{presets.map(p=><option key={p}>{p}</option>)}
    </select></label>
    <label>참고 URL 또는 영상 링크<input type="url" maxLength={2048} placeholder="https://" value={value.url} onChange={e=>{
      request.current++;setLink([]);setStatus("");update({url:e.target.value},image,[]);
    }}/></label>
    <button type="button" disabled={!value.url} onClick={async()=>{
      const id=++request.current;setStatus("공개 페이지 구조 확인 중…");
      try{const data=await inspectUrl(value.url.trim());if(id===request.current){setLink(data);update({},image,data);setStatus("링크 구조를 반영했습니다.");}}
      catch{if(id===request.current)setStatus("링크를 읽지 못했습니다. 공개 HTTPS 주소 또는 캡처를 사용하세요.");}
    }}>링크 분석</button>
    <label>캡처 또는 구조 요약 파일<input type="file" accept=".png,.jpg,.jpeg,.webp,.txt" onChange={async e=>{
      const file=e.target.files?.[0];const id=++request.current;
      setImage([]);update({},[],link);setStatus("");
      if(!file)return;
      try{const result=await analyze(file);if(id===request.current){setImage(result.insights);update(result.structure!==undefined?{structure:result.structure}:{},result.insights,link);setStatus("파일 분석 완료");}}
      catch(err){if(id===request.current)setStatus(err instanceof Error?err.message:"파일을 읽지 못했습니다.");}
    }}/></label>
    <label>구조 요약<textarea maxLength={2000} value={value.structure} onChange={e=>update({structure:e.target.value})}/></label>
    <label>추가 방향성<textarea maxLength={1000} placeholder="살릴 점과 바꾸고 싶은 점" value={value.direction} onChange={e=>update({direction:e.target.value})}/></label>
    <small role="status">{status}</small>
    {value.insights.length>0 && <p>적용 요약 · {value.insights.join(" · ")}</p>}
    <small>원문과 심볼을 복사하지 않고 색감과 구조의 특징만 참고합니다.</small>
  </fieldset>;
}
