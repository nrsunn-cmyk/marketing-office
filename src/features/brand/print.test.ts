import {describe,it,expect} from "vitest";
import {PDFDocument, PDFName, PDFRawStream} from "pdf-lib";
import {ico,mm,printCards,toCmyk} from "./print";
import {profileSchema} from "./profile";
describe("브랜드 출력 규격",()=>{
  it("투명 배경은 흰 종이로, 검정은 K 단색으로 처리한다",()=>{
    expect([...toCmyk(new Uint8ClampedArray([0,0,0,0,0,0,0,255,255,0,0,255]))]).toEqual([0,0,0,0,0,0,0,255,0,255,255,0]);
  });
  it("ICO의 16·32 픽셀 이미지 위치를 분리한다",()=>{
    const data=ico(Uint8Array.of(7,8),Uint8Array.of(9));
    const view=new DataView(data.buffer);
    expect([data[6],data[22],view.getUint32(18,true),view.getUint32(34,true)]).toEqual([16,32,38,40]);
    expect(data[40]).toBe(9);
  });
  it.each([true,false])("양면 PDF 94×54mm, 재단 90×50mm, CMYK, 재단선 %s",async crop=>{
    const side={width:1110,height:638,getContext:()=>({getImageData:()=>({data:new Uint8ClampedArray(1110*638*4)})})} as unknown as HTMLCanvasElement;
    const doc=await PDFDocument.load(await printCards(side,side,crop));
    expect(doc.getPageCount()).toBe(2);
    for(const page of doc.getPages()){
      expect(page.getWidth()/mm).toBeCloseTo(94);
      expect(page.getHeight()/mm).toBeCloseTo(54);
      expect(page.getTrimBox().width/mm).toBeCloseTo(90);
      expect(page.getTrimBox().height/mm).toBeCloseTo(50);
    }
    const images=doc.context.enumerateIndirectObjects().filter(([,obj])=>obj instanceof PDFRawStream && obj.dict.get(PDFName.of("ColorSpace"))===PDFName.of("DeviceCMYK"));
    expect(images).toHaveLength(2);
  });
  it("프로필에서 실행 코드와 외부 참조를 거부한다",()=>{
    const check=(svg:string)=>profileSchema.shape.svg.safeParse(svg).success;
    expect(check('<svg width="12"><path d="M1 1"/></svg>')).toBe(true);
    expect(check('<svg width="12"><script>alert(1)</script></svg>')).toBe(false);
    expect(check('<svg onload="foo()"></svg>')).toBe(false);
    expect(check('<svg width="12"><image href="https://example.org"/></svg>')).toBe(false);
  });
});
