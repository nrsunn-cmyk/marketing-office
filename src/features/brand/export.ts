import { PDFDocument } from "pdf-lib";
import { zipSync, strToU8 } from "fflate";
import type { BrandProfile } from "./types";
import { ico, printCards } from "./print";

function file(bytes:Uint8Array,name:string,type:string) {
  return new File([new Uint8Array(bytes)],name,{type});
}
export function download(f:File) {
  const a=document.createElement("a");
  a.href=URL.createObjectURL(f);
  a.download=f.name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
async function png(c:HTMLCanvasElement){
  const b=await new Promise<Blob>((resolve,reject)=>c.toBlob(v=>v ? resolve(v) : reject(new Error("PNG 변환 실패"))));
  return new Uint8Array(await b.arrayBuffer());
}
function canvas(w:number,h:number) {
  const c=document.createElement("canvas");
  c.width=w;c.height=h;
  return c.getContext("2d")!;
}
async function image(svg:string){
  const img=new Image();
  img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
  await img.decode();
  return img;
}
function fit(ctx:CanvasRenderingContext2D,img:HTMLImageElement,x:number,y:number,w:number,h:number){
  const scale=Math.min(w/img.naturalWidth,h/img.naturalHeight);
  const width=img.naturalWidth*scale,height=img.naturalHeight*scale;
  ctx.drawImage(img,x+(w-width)/2,y+(h-height)/2,width,height);
}
export async function brandFiles(p:BrandProfile){
  const logo=await image(p.svg),icon=p.iconSvg ? await image(p.iconSvg) : logo;
  const ctx=canvas(1800,Math.max(1,Math.round(1800*logo.naturalHeight/logo.naturalWidth)));
  fit(ctx,logo,0,0,ctx.canvas.width,ctx.canvas.height);
  const raster=await png(ctx.canvas);
  const pack:Record<string,Uint8Array>={};
  for(const size of [16,32,180,512]){
    const square=canvas(size,size);
    fit(square,icon,0,0,size,size);
    pack["favicon-"+size+".png"]=await png(square.canvas);
  }
  pack["favicon.ico"]=ico(pack["favicon-16.png"],pack["favicon-32.png"]);
  const guide=canvas(1240,1754);
  guide.fillStyle="#fff";guide.fillRect(0,0,1240,1754);
  function line(text:string,y:number,size=32) {
    guide.font="600 "+size+"px Pretendard, sans-serif";
    guide.fillStyle="#192138";guide.fillText(text,86,y,1068);
  }
  line("BRAND  /  01      브랜드 사용 가이드",120);
  line(p.name,240,68);
  line([p.industry,p.mood].filter(Boolean).join("   ·   "),306);
  guide.fillStyle=p.colors[3];guide.fillRect(86,370,1068,470);
  fit(guide,logo,140,412,960,386);
  line("브랜드 색상",960,40);
  p.colors.forEach((color,i)=>{
    guide.fillStyle=color;guide.fillRect(86+i*271,1010,252,125);
    guide.strokeStyle="#bbb";guide.strokeRect(86+i*271,1010,252,125);
    guide.fillStyle="#192138";guide.fillText(["메인","보조","포인트","배경"][i],86+i*271,1190);
    guide.fillText(color,86+i*271,1240);
  });
  line("추천 글꼴   "+p.font,1380,40);
  line("최소 너비 120px · 심볼 16px 이상",1480);
  line("로고 높이의 ¼ 이상 여백을 두고 원본 비율을 유지하세요.",1550);
  line("배경과 대비가 낮을 때는 밝거나 어두운 단색 배경을 사용하세요.",1620);
  const doc=await PDFDocument.create();
  doc.addPage([595,842]).drawImage(await doc.embedPng(await png(guide.canvas)),{x:0,y:0,width:595,height:842});
  const pdf=await doc.save();
  const files=[file(raster,"logo.png","image/png"),file(pdf,"brand-guide.pdf","application/pdf")];
  const archive=file(zipSync({"logo.svg":strToU8(p.svg),"logo.png":raster,"brand-guide.pdf":pdf,"favicons.zip":zipSync(pack)}),"brand-kit.zip","application/zip");
  return {files,archive};
}
export async function cardFiles(front:HTMLCanvasElement,back:HTMLCanvasElement,crop:boolean,format:"pdf"|"png"){
  const pdf=file(await printCards(front,back,crop),"bizcard.pdf","application/pdf");
  return {files:[pdf],archive:format==="pdf" ? pdf : file(zipSync({"front.png":await png(front),"back.png":await png(back)}),"bizcard.zip","application/zip")};
}
