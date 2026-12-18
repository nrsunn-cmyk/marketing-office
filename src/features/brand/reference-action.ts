"use server";
import { requireAdminOr404 } from "@/app/admin/admin-parts";
import { safeFetch } from "@/features/autokit/tistory/utils/safeFetch";

export async function inspectUrl(raw:string):Promise<string[]> {
  await requireAdminOr404();
  const url=new URL(raw);
  if(raw.length>2048 || url.protocol!=="https:" || url.port) throw new Error("공개 HTTPS 링크만 지원합니다.");
  const {response}=await safeFetch(raw,{signal:AbortSignal.timeout(7000),cache:"no-store"},target=>{
    if(target.protocol!=="https:" || target.port) throw new Error("공개 HTTPS 링크만 지원합니다.");
  });
  const type=response.headers.get("content-type") ?? "";
  if(!response.ok || !response.body || !/^(text\/html|video\/)/i.test(type)){
    await response.body?.cancel();throw new Error("분석할 수 없는 링크입니다.");
  }
  if(type.startsWith("video/")){
    await response.body.cancel();return ["영상형 · 도입부에 선명한 심볼을 두고 정보는 간결하게"];
  }
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let html="";
  try {
    while(html.length<300000){
      const {value,done}=await reader.read();
      if(done) break;
      html+=decoder.decode(value,{stream:true});
    }
  } finally { await reader.cancel(); }
  const count=(re:RegExp)=>html.match(re)?.length ?? 0;
  return [
    count(/<video\b|og:video|video:duration/gi) ? "영상형 · 짧고 선명한 시선 흐름" : count(/<img\b/gi)>3 ? "이미지형 · 대담한 심볼 중심" : "정보형 · 간결한 글자 중심",
    count(/<h[2-4]\b/gi)>2 ? "제목과 보조 정보의 굵기 대비" : "한 가지 포인트와 넓은 여백"
  ];
}
