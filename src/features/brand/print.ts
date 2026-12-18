import { PDFDocument, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState } from "pdf-lib";

export function toCmyk(rgba:Uint8ClampedArray) {
  const out=new Uint8Array(rgba.length);
  for(let i=0;i<rgba.length;i+=4){
    const alpha=rgba[i+3]/255;
    const max=Math.max(rgba[i],rgba[i+1],rgba[i+2]);
    const base=255-(255-max)*alpha;
    for(let j=0;j<3;j++) out[i+j]=base ? Math.round(255*(max-rgba[i+j])*alpha/base) : 0;
    out[i+3]=Math.round(255-base);
  }
  return out;
}
export const mm=72/25.4;
export async function printCards(front:HTMLCanvasElement,back:HTMLCanvasElement,crop:boolean){
  const doc=await PDFDocument.create();
  const w=94*mm,h=54*mm;
  for(const side of [front,back]){
    const page=doc.addPage([w,h]);
    page.setTrimBox(2*mm,2*mm,90*mm,50*mm);
    page.setBleedBox(0,0,w,h);
    const {width,height}=side;
    const rgba=side.getContext("2d")!.getImageData(0,0,width,height).data;
    const image=doc.context.flateStream(toCmyk(rgba),{Type:"XObject",Subtype:"Image",Width:width,Height:height,ColorSpace:"DeviceCMYK",BitsPerComponent:8});
    const key=page.node.newXObject("Card",doc.context.register(image));
    page.pushOperators(pushGraphicsState(),concatTransformationMatrix(w,0,0,h,0,0),drawObject(key),popGraphicsState());
    if(crop) for(const x of [0,w]) for(const y of [0,h]){
      const dx=x ? -mm : mm, dy=y ? -mm : mm;
      page.drawLine({start:{x,y:y+2*dy},end:{x:x+1.6*dx,y:y+2*dy},thickness:.3});
      page.drawLine({start:{x:x+2*dx,y},end:{x:x+2*dx,y:y+1.6*dy},thickness:.3});
    }
  }
  return doc.save();
}

export function ico(small:Uint8Array,large:Uint8Array) {
  const out=new Uint8Array(38+small.length+large.length);
  const view=new DataView(out.buffer);
  out.set([0,0,1,0,2,0]);
  let offset=38;
  [small,large].forEach((data,i)=>{
    const size=i ? 32 : 16, pos=6+i*16;
    out.set([size,size,0,0,1,0,32,0],pos);
    view.setUint32(pos+8,data.length,true);
    view.setUint32(pos+12,offset,true);
    out.set(data,offset);
    offset+=data.length;
  });
  return out;
}
