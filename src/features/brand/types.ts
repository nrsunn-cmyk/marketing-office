import type { ReactNode } from "react";
export type BrandProfile = { name:string; industry:string; mood:string; slogan:string; colors:[string,string,string,string]; font:string; svg:string; iconSvg?:string };
export type Benchmark = { direction:string; structure:string; preset:string; url:string; insights:string[] };
type Common = { profile:BrandProfile|null; reference:ReactNode; benchmark:Benchmark; busy:boolean };
export type LogoProps = Common & { onConfirm:(profile:BrandProfile)=>Promise<void> };
export type CardProps = Common & { onExport:(front:HTMLCanvasElement,back:HTMLCanvasElement,crop:boolean,format:"pdf"|"png")=>Promise<void> };
