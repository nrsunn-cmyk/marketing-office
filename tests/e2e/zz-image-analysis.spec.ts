import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { adminClient, loginAsOwner, ownerSupabase, unique } from "./helpers";

/**
 * AUTOKIT-IMG-RESUME-01: 자료실 이미지 AI 분석 화면(키 없음·운영 스위치 꺼짐 상태).
 * 외부 AI 호출은 없다. 분석 결과는 로컬 시험 스택 관리자 연결로 미리 넣어 보여 주기만 확인한다.
 */
test.describe.configure({ mode: "serial" });

// 이 파일만 단독으로 돌리면 개발 서버가 화면마다 처음 컴파일한다. 공용 설정은 그대로 두고 이 파일의 기다림만 늘린다
const expect = baseExpect.configure({ timeout: 60_000 });

/** helpers.loginWithWorkspace 와 같은 동작(첫 화면 또는 업무실 만들기), 기다림만 길게 */
async function loginWithWorkspace(page: Page) {
  await loginAsOwner(page);
  const setupField = page.getByLabel("업무실 이름 (필수)");
  const homeMenu = page.getByRole("list", { name: "현황 숫자" });
  await expect(setupField.or(homeMenu)).toBeVisible();
  if (await setupField.isVisible()) {
    await setupField.fill("나다움 업무실");
    await page.getByLabel("상호 (견적서 공급자) (필수)").fill("나다움 마케팅");
    await page.getByRole("button", { name: "업무실 만들기" }).click();
    await expect(homeMenu).toBeVisible();
  }
}

const RESULT = {
  summary: "합성 카페 사진: 원목 탁자 위 라테 한 잔",
  altText: "원목 탁자 위 라테 한 잔",
  tags: ["카페", "라테"],
  colors: ["#8B5A2B", "#F5F0E6"],
  mood: "따뜻하고 차분함",
  brandCheck: [{ rule: "로고 여백 확보", ok: false, note: "로고가 보이지 않음" }],
  channelFit: { blog: "본문 첫 사진", instagram: "피드 첫 장", threads: "글 첨부 사진" },
};

let png: { id: string; name: string };
let gif: { id: string; name: string };
let pdf: { id: string; name: string };

test("자료실 이미지 상세에 「이미지 설명 분석」 링크, 분석 화면은 꺼진 안내만(분석하기 단추 없음)", async ({ page }) => {
  await loginWithWorkspace(page);
  const sb = await ownerSupabase();
  const ws = (await sb.from("workspaces").select("id").limit(1).single()).data!.id;
  const made = await sb.from("clients").insert({ workspace_id: ws, name: unique("이미지분석고객") });
  if (made.error) throw made.error;
  // 실제 흐름대로 자료실 「자료 올리기」 창으로 올린다(서명 예약·확인을 거쳐 저장 완료 상태가 된다)
  const upload = async (name: string, mimeType: string, buffer: Buffer) => {
    await page.goto("/assets");
    await page.getByRole("button", { name: "+ 자료 올리기" }).click();
    const dlg = page.getByRole("dialog", { name: "자료 올리기" });
    const target = dlg.getByLabel("올릴 곳");
    await target.selectOption((await target.locator('optgroup[label="고객 공통 자료"] option').first().getAttribute("value"))!);
    await dlg.getByLabel("파일", { exact: true }).setInputFiles({ name, mimeType, buffer });
    await dlg.getByRole("button", { name: "파일 올리기" }).click();
    await expect(dlg.getByRole("status").filter({ hasText: "자료 파일을 올리고 저장을 확인했습니다" })).toBeVisible();
    await page.keyboard.press("Escape");
    const row = await sb.from("source_assets").select("id").eq("file_name", name).single();
    if (row.error) throw row.error;
    return { id: row.data.id as string, name };
  };
  const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  png = await upload(unique("합성카페") + ".png", "image/png", Buffer.from([...PNG_SIG, ...Array(64).fill(0)]));
  gif = await upload(unique("합성움짤") + ".gif", "image/gif", Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(64)]));
  pdf = await upload(unique("합성안내") + ".pdf", "application/pdf", Buffer.from("%PDF-1.4 합성 안내"));

  await page.goto(`/assets?sel=${png.id}`);
  const insp = page.getByRole("complementary", { name: "자료 상세", exact: true });
  await expect(insp).toContainText(png.name);
  await insp.getByRole("link", { name: "이미지 설명 분석" }).click();
  await expect(page).toHaveURL(new RegExp(`/assets/${png.id}/analysis$`), { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "이미지 설명 분석" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "아직 준비 중입니다" })).toBeVisible();
  await expect(page.getByRole("button", { name: "분석하기" })).toHaveCount(0);
  await expect(page.locator("[data-image-analysis-result]")).toHaveCount(0);
});

test("이미지가 아닌 자료에는 링크가 없고, GIF 는 형식 안내, 없는 자료는 찾을 수 없음", async ({ page }) => {
  await loginWithWorkspace(page);
  await page.goto(`/assets?sel=${pdf.id}`);
  const insp = page.getByRole("complementary", { name: "자료 상세", exact: true });
  await expect(insp).toContainText(pdf.name);
  await expect(insp.getByRole("link", { name: "이미지 설명 분석" })).toHaveCount(0);

  await page.goto(`/assets/${gif.id}/analysis`);
  await expect(page.getByRole("status").filter({ hasText: "PNG·JPEG·WEBP 이미지만 분석할 수 있습니다." })).toBeVisible();
  await expect(page.getByRole("button", { name: "분석하기" })).toHaveCount(0);

  // 화면이 흘려 보내기(Suspense) 뒤에 notFound 를 부르므로 상태 코드는 200이다. 다른 화면 시험(workbench)과 같이 제목으로 본다
  await page.goto(`/assets/${randomUUID()}/analysis`);
  await expect(page.getByRole("heading", { level: 1, name: "찾을 수 없습니다" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "이미지 설명 분석" })).toHaveCount(0);
});

test("미리 넣은 분석 결과가 보이고 대체 텍스트를 복사할 수 있다, 접근성 위반 없음", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await loginWithWorkspace(page);
  const admin = adminClient();
  const sb = await ownerSupabase();
  const ws = (await sb.from("workspaces").select("id, owner_user_id").limit(1).single()).data!;
  const ins = await admin.from("image_analysis_runs").insert({
    workspace_id: ws.id, asset_id: png.id, provider: "anthropic", model: "claude-sonnet-5-5", cost_estimate_usd_micro: 32000,
    input_hash: "e".repeat(64), status: "succeeded", result: RESULT, finished_at: new Date().toISOString(), cost_usd_micro: 7000, created_by: ws.owner_user_id,
  });
  if (ins.error) throw ins.error;

  await page.goto(`/assets/${png.id}/analysis`);
  const box = page.locator("[data-image-analysis-result]");
  await expect(box).toContainText(RESULT.summary);
  await expect(box).toContainText(RESULT.mood);
  await expect(box).toContainText("확인 필요 · 로고 여백 확보");
  await expect(box).toContainText(`인스타그램 · ${RESULT.channelFit.instagram}`);
  await expect(page.getByRole("heading", { name: "최근 분석" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "완료" })).toHaveCount(1);
  await box.getByRole("button", { name: "사진 설명 복사" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(RESULT.altText);

  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});
