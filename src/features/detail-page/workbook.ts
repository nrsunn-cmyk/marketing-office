import { zipBytes } from "@/features/autokit/insta/cardnews/lib/zip";
import type { CopySheet } from "./planning";

const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRel = "http://schemas.openxmlformats.org/package/2006/relationships";
const content = "application/vnd.openxmlformats-officedocument.spreadsheetml";

function xml(text: string) {
  return text.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function worksheet(sheet: CopySheet) {
  const rows = [sheet.headers, ...sheet.rows].map((row, i) => {
    const cells = row.map((value, j) => {
      if (value.length > 32767) throw new Error("엑셀 한 칸에 입력할 수 있는 글자 수를 초과했습니다.");
      const address = String.fromCharCode(65 + j) + (i + 1);
      // 입력값은 수식으로 해석하지 않도록 반드시 문자열 셀로 쓴다.
      return `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    });
    return `<row r="${i + 1}">${cells.join("")}</row>`;
  });
  return `<worksheet xmlns="${main}"><cols><col min="1" max="${sheet.headers.length}" width="28" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData></worksheet>`;
}

export function copyWorkbook(sheets: CopySheet[]) {
  if (!sheets.length) throw new Error("01~10 섹션을 하나 이상 선택해 주세요.");
  const files: Record<string, string> = {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${content}.sheet.main+xml"/>
      ${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${content}.worksheet+xml"/>`).join("")}
    </Types>`,
    "_rels/.rels": `<Relationships xmlns="${packageRel}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>
      ${sheets.map(({ name }, i) => `<sheet name="${xml(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}
    </sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageRel}">
      ${sheets.map((_, i) => `<Relationship Id="rId${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join("")}
    </Relationships>`,
  };
  sheets.forEach((sheet, i) => { files[`xl/worksheets/sheet${i+1}.xml`] = worksheet(sheet); });
  const encoder = new TextEncoder();
  return zipBytes(Object.entries(files).map(([name, body]) => ({ name, data: encoder.encode(body) })));
}
