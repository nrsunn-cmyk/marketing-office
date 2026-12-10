import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { loginWithWorkspace, ownerSupabase } from "./helpers";

/**
 * 자료실·결과물 화면, 메뉴 6개(견적 현황 포함), 휴대폰 자료 추가 창.
 * 파일 이름이 zz 로 시작해 앞의 E2E가 만든 자료·결과물이 있는 상태에서 실행된다.
 */

test.describe.configure({ mode: "serial" });

async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = r.violations.map(
    (v) => `${v.id}(${v.impact}): ${v.nodes.length}개 — ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" / ")}`,
  );
  expect(summary, `${label} 접근성 위반`).toEqual([]);
}

test("메뉴 6개, 지금 있는 메뉴 표시", async ({ page }) => {
  await loginWithWorkspace(page);
  const nav = page.getByRole("navigation", { name: "주 메뉴" });
  // FRONT-ADM-E1-UI-01: 「견적 현황」(/quotes) 메뉴가 더해져 6개(REL-APPROVED-3 D1)
  await expect(nav.getByRole("link")).toHaveText([/현황/, /고객/, /프로젝트/, /자료실/, /결과물/, /견적 현황/]);
  // 개발 서버는 새 화면을 처음 열 때 화면을 만드는 시간이 걸린다. 정해진 시간만큼 기다리지 않고
  // 실제로 주소가 바뀌었는지 확인한 뒤 제목을 본다(Codex M12 검수: 첫 실행 1회 실패).
  await nav.getByRole("link", { name: /자료실/ }).click();
  await expect(page).toHaveURL(/\/assets$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "자료실" })).toBeVisible();
  await expect(nav.getByRole("link", { name: /자료실/ })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: /결과물/ }).click();
  await expect(page).toHaveURL(/\/results$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "결과물" })).toBeVisible();
  await expect(nav.getByRole("link", { name: /결과물/ })).toHaveAttribute("aria-current", "page");
});

test("자료실: 모든 고객의 자료를 모아 보고 분류·이름으로 좁힌다(1안 카드 + 상세)", async ({ page }) => {
  await loginWithWorkspace(page);
  await page.goto("/assets");
  const list = page.getByRole("list", { name: "자료실 목록" });
  const pdf = list.getByRole("listitem").filter({ hasText: "회사소개서.pdf" });
  await expect(pdf).toBeVisible();
  // 카드를 고르면 오른쪽(휴대폰은 아래) 상세에 고객·내려받기가 보인다
  await pdf.getByRole("link").click();
  await expect(page).toHaveURL(/sel=/);
  const insp = page.getByRole("complementary", { name: "자료 상세", exact: true });
  await expect(insp).toContainText("회사소개서.pdf");
  await expect(insp.getByRole("link", { name: /가상고객A/ })).toBeVisible();
  await expect(insp.getByRole("link", { name: "내려받기" })).toBeVisible();

  const cats = page.getByRole("navigation", { name: "자료 분류" });
  await expect(cats.getByRole("link")).toHaveText(["전체", "이미지", "음악", "영상", "문서", "파일"]);
  await cats.getByRole("link", { name: "이미지" }).click();
  await expect(page).toHaveURL(/cat=image/);
  await expect(cats.getByRole("link", { name: "이미지" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("회사소개서.pdf")).toHaveCount(0);
  await cats.getByRole("link", { name: "문서" }).click();
  await expect(page).toHaveURL(/cat=document/);
  await expect(list.getByRole("listitem").filter({ hasText: "회사소개서.pdf" })).toBeVisible();

  const search = page.getByRole("search", { name: "자료 찾기" });
  await cats.getByRole("link", { name: "전체" }).click();
  await expect(page).not.toHaveURL(/cat=/);
  await search.getByLabel("이름").fill("회사소개서");
  await search.getByRole("button", { name: "찾기" }).click();
  await expect(page).toHaveURL(/q=/);
  for (const item of await list.getByRole("listitem").all()) await expect(item).toContainText("회사소개서");

  await search.getByLabel("이름").fill("없는자료%_");
  await search.getByRole("button", { name: "찾기" }).click();
  await expect(page.getByText("조건에 맞는 자료가 없습니다.")).toBeVisible();
});

test("자료실 1안: 올릴 곳을 골라 올리고, 이름 수정, 휴지통, 되살리기, 2단계 영구 삭제", async ({ page }) => {
  test.setTimeout(120_000);
  const marker = `자료실1안-${Date.now().toString(36)}`;
  await loginWithWorkspace(page);
  await page.goto("/assets");
  await expect(page.getByRole("progressbar", { name: "업무실 자료 용량" })).toBeVisible();
  // Tester O1: 막대는 저장을 마친 자료 기준이라는 안내
  await expect(page.getByText("저장을 마친 자료 기준입니다.", { exact: false })).toBeVisible();

  // 올릴 곳을 고르기 전에는 파일 칸이 없다
  const open = page.getByRole("button", { name: "+ 자료 올리기" });
  await open.click();
  const dlg = page.getByRole("dialog", { name: "자료 올리기" });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByLabel("파일", { exact: true })).toHaveCount(0);
  await expect(dlg.getByText("올릴 곳을 고르면 파일을 선택할 수 있습니다.")).toBeVisible();
  const target = dlg.getByLabel("올릴 곳");
  const client = await target.locator('optgroup[label="고객 공통 자료"] option').first().getAttribute("value");
  await target.selectOption(client!);
  await dlg.getByLabel("파일", { exact: true }).setInputFiles({ name: `${marker}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${marker}`) });
  await dlg.getByRole("button", { name: "파일 올리기" }).click();
  await expect(dlg.getByRole("status").filter({ hasText: "자료 파일을 올리고 저장을 확인했습니다" })).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press("Escape");
  await expect(dlg).toBeHidden();
  await expect(open).toBeFocused();
  // 관찰 O-a: 다시 열면 이전 올릴 곳이 남지 않는다
  await open.click();
  await expect(target).toHaveValue("");
  await expect(dlg.getByText("올릴 곳을 고르면 파일을 선택할 수 있습니다.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dlg).toBeHidden();

  const list = page.getByRole("list", { name: "자료실 목록" });
  await page.goto(`/assets?${new URLSearchParams({ q: marker })}`);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  const insp = page.getByRole("complementary", { name: "자료 상세", exact: true });
  await expect(insp).toContainText(`${marker}.pdf`);

  await insp.locator("summary", { hasText: "이름 수정" }).click();
  await insp.getByLabel("새 이름").fill(`${marker}-새이름.pdf`);
  await insp.getByRole("button", { name: "이름 저장" }).click();
  await expect(page.getByRole("status").filter({ hasText: "이름을 바꿨습니다." }).first()).toBeVisible();
  await expect(list.getByRole("listitem").first()).toContainText(`${marker}-새이름.pdf`);

  await insp.getByRole("button", { name: "휴지통으로" }).click();
  await expect(page.getByText("조건에 맞는 자료가 없습니다.")).toBeVisible();

  // 휴지통: 안내, 남은 날, 되살리기
  await page.goto(`/assets?${new URLSearchParams({ trash: "1", q: marker })}`);
  await expect(page.getByRole("status").filter({ hasText: "휴지통 (30일 보관)" })).toBeVisible();
  await expect(list.getByRole("listitem").first()).toContainText("D-30");
  const tInsp = page.getByRole("complementary", { name: "휴지통 자료 상세" });
  await tInsp.getByRole("button", { name: "되살리기" }).click();
  await expect(page.getByText("조건에 맞는 자료가 없습니다.")).toBeVisible();
  await page.goto(`/assets?${new URLSearchParams({ q: marker })}`);
  await expect(list.getByRole("listitem")).toHaveCount(1);

  // 다시 휴지통에 넣고 2단계로 영구 삭제
  await insp.getByRole("button", { name: "휴지통으로" }).click();
  await expect(page.getByText("조건에 맞는 자료가 없습니다.")).toBeVisible();
  await page.goto(`/assets?${new URLSearchParams({ trash: "1", q: marker })}`);
  await expect(tInsp.getByRole("button", { name: "영구 삭제 확정" })).toBeHidden();
  await tInsp.locator("summary", { hasText: "영구 삭제" }).click();
  const confirm = tInsp.getByRole("group", { name: "영구 삭제 확인" });
  await expect(confirm).toContainText("되돌릴 수 없습니다.");
  await confirm.getByRole("button", { name: "영구 삭제 확정" }).click();
  await expect(page.getByText("조건에 맞는 자료가 없습니다.")).toBeVisible();
  await page.goto(`/assets?${new URLSearchParams({ q: marker })}`);
  await expect(page.getByText("조건에 맞는 자료가 없습니다.")).toBeVisible();
  await axe(page, "/assets 빈 검색");
});

test("자료실 업로드 창: 올리는 중에는 올릴 곳이 잠기고, 처음 고른 곳에 저장된 뒤 다시 풀린다(QA O1)", async ({ page }) => {
  test.setTimeout(120_000);
  const marker = `자료실잠금-${Date.now().toString(36)}`;
  await loginWithWorkspace(page);
  // 저장소 서명 주소 PUT 을 붙잡아 두었다가 확인이 끝나면 보낸다
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let held = 0;
  await page.route("**/storage/v1/object/**", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    held++;
    await gate;
    await route.continue();
  });
  await page.goto("/assets");
  const open = page.getByRole("button", { name: "+ 자료 올리기" });
  await open.click();
  const dlg = page.getByRole("dialog", { name: "자료 올리기" });
  const target = dlg.getByLabel("올릴 곳");
  const first = target.locator('optgroup[label="고객 공통 자료"] option').first();
  const firstValue = (await first.getAttribute("value"))!;
  const firstName = (await first.textContent())!.trim();
  await target.selectOption(firstValue);
  await expect(target).toBeEnabled();
  await dlg.getByLabel("파일", { exact: true }).setInputFiles({ name: `${marker}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${marker}`) });
  await dlg.getByRole("button", { name: "파일 올리기" }).click();

  // 올리는 중: 잠김 + 안내, 대상 값 그대로
  await expect.poll(() => held, { timeout: 30_000 }).toBe(1);
  await expect(target).toBeDisabled();
  await expect(target).toHaveValue(firstValue);
  await expect(dlg.getByText("파일을 올리는 동안에는 올릴 곳을 바꿀 수 없습니다.", { exact: false })).toBeVisible();
  await expect(target).toHaveAccessibleDescription(/파일을 올리는 동안에는 올릴 곳을 바꿀 수 없습니다/);
  // 닫았다 열어도 올리는 중이면 대상과 진행이 남는다
  await page.keyboard.press("Escape");
  await open.click();
  await expect(target).toHaveValue(firstValue);
  await expect(target).toBeDisabled();

  release();
  await expect(dlg.getByRole("status").filter({ hasText: "자료 파일을 올리고 저장을 확인했습니다" })).toBeVisible({ timeout: 60_000 });
  // 끝나면 다시 고를 수 있고 안내는 사라진다
  await expect(target).toBeEnabled();
  await expect(dlg.getByText("파일을 올리는 동안에는 올릴 곳을 바꿀 수 없습니다.", { exact: false })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.unroute("**/storage/v1/object/**");

  // 처음 고른 고객에 저장됐다
  await page.goto(`/assets?${new URLSearchParams({ q: marker })}`);
  await expect(page.getByRole("list", { name: "자료실 목록" }).getByRole("listitem")).toHaveCount(1);
  const insp = page.getByRole("complementary", { name: "자료 상세", exact: true });
  await expect(insp.locator("dt", { hasText: /^고객$/ }).locator("xpath=following-sibling::dd[1]")).toContainText(firstName);
});

test("결과물: 로고·견적을 모아 보고, 승인본 있는 것만 볼 수 있다", async ({ page }) => {
  await loginWithWorkspace(page);
  await page.goto("/results");
  const list = page.getByRole("list", { name: "결과물 목록" });
  await expect(list.getByRole("link", { name: "로고 브리프·프롬프트" }).first()).toBeVisible();
  await expect(list.getByRole("link", { name: "견적" }).first()).toBeVisible();

  const search = page.getByRole("search", { name: "결과물 찾기" });
  await search.getByLabel("종류").selectOption("quote");
  await search.getByLabel("승인본 있는 것만").check();
  await search.getByRole("button", { name: "찾기" }).click();
  const items = list.getByRole("listitem");
  await expect(items.first()).toBeVisible();
  for (const item of await items.all()) {
    await expect(item.getByRole("link").first()).toHaveText("견적");
    await expect(item.getByText(/승인본 \d+번/)).toBeVisible();
  }
  // 결과물에서 작업 화면으로 이동
  await items.first().getByRole("link", { name: "견적" }).click();
  await expect(page.getByRole("form", { name: "견적 작성" })).toBeVisible();
});

test("휴대폰: 자료 추가는 아래쪽 창에서 하고, 닫으면 여는 버튼으로 돌아간다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await loginWithWorkspace(page);
  await page.goto("/projects");
  await page.getByRole("list", { name: "프로젝트 목록" }).getByRole("link").first().click();
  const open = page.getByRole("button", { name: "자료 추가 열기" });
  await open.click();
  const sheet = page.getByRole("dialog", { name: "자료 추가" });
  await expect(sheet).toBeVisible();
  await axe(page, "휴대폰 자료 추가 창");

  await sheet.getByText("메모 추가").click();
  await sheet.getByLabel("내용").fill("휴대폰에서 남긴 메모");
  await sheet.getByRole("button", { name: "메모 저장" }).click();
  await expect(sheet.getByRole("status").filter({ hasText: "메모를 저장했습니다." })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(open).toBeFocused();
  await expect(page.getByText("휴대폰에서 남긴 메모").filter({ visible: true }).first()).toBeVisible();
});

test("자료실·결과물 접근성 검사와 휴대폰 가로 스크롤 없음", async ({ page }) => {
  await loginWithWorkspace(page);
  for (const url of ["/assets", "/results"]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    await axe(page, url);
  }
  for (const width of [390, 640]) {
    await page.setViewportSize({ width, height: 900 });
    for (const url of ["/assets", "/results"]) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${url} ${width}px 가로 스크롤`).toBeLessThanOrEqual(1);
    }
  }
});

test("CR08 제목 없는 메모·링크도 화면에 보이는 이름으로 찾는다", async ({ page }) => {
  const marker = `표시이름-${Date.now().toString(36)}`;
  // 검색어마다 이번 실행의 표시(marker)를 넣어, 같은 DB에서 다시 실행해도 이전 자료가 섞이지 않게 한다(Codex 재검수)
  const memo = `${marker} 제목 없는 통화 메모, (괄호${marker})와 쉼표 포함`;
  const url = `https://example.com/${marker}`;
  const titled = `${marker}-%_\\자료`;
  // 화면으로 로그인한 뒤, 시험 자료는 같은 계정의 Supabase 연결로 빠르게 넣는다.
  await loginWithWorkspace(page);
  const sb = await ownerSupabase();
  const { data: client } = await sb.from("clients").select("id, workspace_id").limit(1).single();
  const added = await sb.from("source_assets").insert([
    { workspace_id: client!.workspace_id, client_id: client!.id, kind: "text", text_content: memo, upload_status: "stored" },
    { workspace_id: client!.workspace_id, client_id: client!.id, kind: "url", url, upload_status: "stored" },
    { workspace_id: client!.workspace_id, client_id: client!.id, kind: "text", file_name: titled, text_content: "본문", upload_status: "stored" },
  ]);
  expect(added.error).toBeNull();

  const list = page.getByRole("list", { name: "자료실 목록" });
  for (const [q, expected, kind] of [
    [`${marker} 제목 없는`, memo, ""],
    [`(괄호${marker})와 쉼표`, memo, ""],
    [url, url, ""],
    [marker, url, "url"],
    [`${marker}-%_\\`, titled, "text"],
  ] as const) {
    await page.goto(`/assets?${new URLSearchParams({ q, kind })}`);
    await expect(list.getByRole("listitem").first(), q).toContainText(expected.slice(0, 40));
    for (const item of await list.getByRole("listitem").all()) await expect(item).toContainText(marker);
  }
  // 종류가 맞지 않으면 나오지 않는다
  await page.goto(`/assets?${new URLSearchParams({ q: marker, kind: "file" })}`);
  await expect(page.getByText("조건에 맞는 자료가 없습니다.")).toBeVisible();
});

test("CR07 결과물이 200개를 넘어도 쪽을 넘겨 모두 볼 수 있다(빠짐·겹침 없음, 걸러 보기 유지)", async ({ page }) => {
  test.setTimeout(180_000);
  const sb = await ownerSupabase();
  const { data: source } = await sb.from("tasks").select("project_id, workspace_id, template_id").eq("type", "logo_brief").limit(1).single();
  const tasks = Array.from({ length: 201 }, () => ({ id: crypto.randomUUID(), ...source!, type: "logo_brief", idempotency_key: crypto.randomUUID() }));
  expect((await sb.from("tasks").insert(tasks)).error).toBeNull();
  for (const t of tasks) {
    const made = await sb.rpc("record_generation", {
      p_task_id: t.id, p_idempotency_key: crypto.randomUUID(), p_input_hash: t.id, p_profile_snapshot: {},
      p_extra_inputs: {}, p_source_refs: [], p_mode: "template",
      // 20261209003000 부터 결과 RPC 는 로고 최소 형식만 받는다(예전 { brief } 만 넣던 것이 D-RS1 화면 오류 202건의 출처)
      p_content: {
        brief: "페이지 시험", imagePrompt: "p", constraints: [], missingInformation: [], generator: { mode: "template", templateVersion: "logo-template@1" },
        input: { companyName: "페이지", industry: null, description: null, mainCustomers: null, strengths: [], preferredStyles: [], colors: [], references: [], forbidden: [], extraNotes: null },
      },
    });
    expect(made.error).toBeNull();
  }
  const { count } = await sb.from("artifacts").select("id", { count: "exact", head: true }).eq("type", "logo_brief");
  expect(count!).toBeGreaterThan(200);

  await loginWithWorkspace(page);
  await page.goto("/results?type=logo_brief");
  const pager = page.getByRole("navigation", { name: "결과물 쪽 이동" });
  await expect(pager).toContainText(`전체 ${count!.toLocaleString("ko-KR")}개 중 1–50번째`);
  const seen = new Set<string>();
  for (let pageNo = 1; pageNo <= 10; pageNo += 1) {
    const hrefs = await page.getByRole("list", { name: "결과물 목록" }).getByRole("listitem").locator("a[href^='/tasks/']").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    for (const h of hrefs) {
      expect(seen.has(h), `겹침: ${h}`).toBe(false);
      seen.add(h);
    }
    const next = pager.getByRole("link", { name: "다음 50개" });
    if ((await next.count()) === 0) break;
    await next.click();
    await expect(page).toHaveURL(new RegExp(`page=${pageNo + 1}`));
    await expect(page).toHaveURL(/type=logo_brief/);
  }
  expect(seen.size).toBe(count);
  await expect(pager.getByRole("link", { name: "처음으로" })).toBeVisible();
});

test("자료실 1안 D1: 띄어쓰기 없는 긴 이름도 320·360·390px 두 열 안에서 말줄임(문서 가로 넘침 없음)", async ({ page }) => {
  const marker = `긴이름${Date.now().toString(36)}`;
  await loginWithWorkspace(page);
  const sb = await ownerSupabase();
  const { data: client } = await sb.from("clients").select("id, workspace_id").limit(1).single();
  const names = [`${marker}${"가".repeat(27)}`, `${marker}${"a".repeat(200)}`];
  const added = await sb.from("source_assets").insert(names.map((n) => ({ workspace_id: client!.workspace_id, client_id: client!.id, kind: "text", file_name: n, text_content: "본문", upload_status: "stored" })));
  expect(added.error).toBeNull();

  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/assets?${new URLSearchParams({ q: marker })}`);
    const list = page.getByRole("list", { name: "자료실 목록" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    // 문서 overflow 를 숨겨 통과하지 않도록 카드 실제 오른쪽 끝과 두 열 폭을 잰다
    const m = await list.evaluate((ul) => {
      const g = ul.getBoundingClientRect();
      const cards = [...ul.querySelectorAll("a")].map((a) => a.getBoundingClientRect());
      const names = [...ul.querySelectorAll("strong")].map((s) => s.scrollWidth > s.clientWidth);
      return { doc: document.documentElement.scrollWidth, gridRight: g.right, right: Math.max(...cards.map((c) => c.right)), widths: cards.map((c) => Math.round(c.width)), clipped: names };
    });
    expect(m.doc, `${width}px 문서 폭`).toBeLessThanOrEqual(width);
    expect(m.right, `${width}px 카드 오른쪽 끝`).toBeLessThanOrEqual(m.gridRight + 0.5);
    if (width > 340) expect(Math.abs(m.widths[0]! - m.widths[1]!), `${width}px 두 열 같은 폭`).toBeLessThanOrEqual(1);
    expect(m.clipped, `${width}px 이름 말줄임`).toEqual([true, true]);
  }
});

test("자료실 1안 D2: OS 다크에서도 활성 분류 탭 글자가 배경과 다르고, 탭·카드 이름은 링크색이 아니다", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await loginWithWorkspace(page);
  await page.goto("/assets");
  const cats = page.getByRole("navigation", { name: "자료 분류" });
  const active = cats.getByRole("link", { name: "전체" });
  await expect(active).toHaveAttribute("aria-current", "page");
  const c = await active.evaluate((a) => ({ fg: getComputedStyle(a).color, bg: getComputedStyle(a).backgroundColor }));
  expect(c.fg, "활성 탭 글자·배경").not.toBe(c.bg);
  // 전역 다크 링크색(globals.css a)에 덮이지 않는다: 비활성 탭·카드 이름은 본문 글자색
  const body = await page.evaluate(() => getComputedStyle(document.querySelector("main")!).color);
  const link = await page.evaluate(() => { const a = document.createElement("a"); a.href = "#"; document.body.append(a); const v = getComputedStyle(a).color; a.remove(); return v; });
  expect(link).not.toBe(body);
  expect(await cats.getByRole("link", { name: "이미지" }).evaluate((a) => getComputedStyle(a).color)).not.toBe(link);
  const name = page.getByRole("list", { name: "자료실 목록" }).locator("strong").first();
  if (await name.count()) expect(await name.evaluate((s) => getComputedStyle(s).color)).not.toBe(link);
  await axe(page, "/assets OS 다크");
});
