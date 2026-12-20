import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { adminClient } from "./helpers";
import { dockerPortLookup, preflight, SHARED_PROJECT_IDS } from "./stack-guard";

/**
 * ADMIN-A11Y-REGRESSION-01(Tester 제안 QA-REGRESSION-PROPOSAL-01 5순위, 원본 Tester 임시 zz-qa-admcine.spec.ts K1):
 * 관리자 전 화면 1440·390 에서 가로 넘침 0, axe serious·critical 0, 활성 탭 aria-current 1개, noindex.
 * 오늘 잡은 D2(흰 칩 대비 2.46:1)·D3(링크의 aria-pressed) 같은 회귀를 사람 기억 없이 잡는다.
 *
 * 계정·안전 장치는 admin.spec.ts 와 같다: 실행마다 고유 합성 계정, app.admins 는 전용 시험 스택(claude-tester-*)을
 * stack-guard 로 다시 대조한 뒤에만 소유자 SQL 로 넣고 뺀다. 끝나면 명단·허용 목록·계정을 정리한다.
 * Tester 원본의 C:/nadaum 경로 읽기·고정 컨테이너 이름은 쓰지 않는다(46a6583 CI 실패와 같은 유형 방지).
 */
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 20_000, navigationTimeout: 45_000 });

const PAGES = [
  "/admin",
  "/admin/usage",
  "/admin/audit",
  "/admin/dev-docs",
  "/admin/dev-docs/approvals",
  "/admin/dev-docs/requests",
  "/admin/dev-docs/planned",
  "/admin/dev-docs/in-progress",
  "/admin/dev-docs/done",
  "/admin/dev-docs/guides",
  "/admin/dev-docs/setup",
  "/admin/p3",
  "/admin/p4",
  "/admin/inquiries",
  "/admin/inquiries/consent",
  "/admin/settings",
  "/admin/legal",
  "/admin/ops",
  "/admin/projects",
  // 자동화 도구(AUTOKIT-RESTORE-01)
  "/admin/autokit/audio/guide",
  "/admin/autokit/audio",
  "/admin/autokit/blog/candidates",
  "/admin/autokit/blog/dashboard",
  "/admin/autokit/blog/extension-connect",
  "/admin/autokit/blog/guide",
  "/admin/autokit/blog",
  "/admin/autokit/blog/posts",
  "/admin/autokit/blog/settings",
  "/admin/autokit/blog/write/ai-form",
  "/admin/autokit/tistory/candidates",
  "/admin/autokit/tistory/dashboard",
  "/admin/autokit/tistory/extension-connect",
  "/admin/autokit/tistory/guide",
  "/admin/autokit/tistory",
  "/admin/autokit/tistory/posts",
  "/admin/autokit/tistory/settings",
  "/admin/autokit/tistory/write/ai-form",
  "/admin/autokit/image/analyze",
  "/admin/autokit/image/guide",
  "/admin/autokit/image",
  "/admin/autokit/image/refine",
  "/admin/autokit/image/settings",
  "/admin/autokit/image/test",
  "/admin/autokit/insta/accounts/select",
  "/admin/autokit/insta/candidates",
  "/admin/autokit/insta/dashboard",
  "/admin/autokit/insta/guide",
  "/admin/autokit/insta",
  "/admin/autokit/insta/posts/new",
  "/admin/autokit/insta/posts",
  "/admin/autokit/insta/settings",
  "/admin/autokit/threads/candidates",
  "/admin/autokit/threads/dashboard",
  "/admin/autokit/threads/guide",
  "/admin/autokit/threads",
  "/admin/autokit/threads/posts/new",
  "/admin/autokit/threads/posts",
  "/admin/autokit/threads/settings",
  "/admin/autokit/video/analyze",
  "/admin/autokit/video/guide",
  "/admin/autokit/video/ideate",
  "/admin/autokit/video",
  "/admin/autokit/video/prompts",
  "/admin/autokit/video/script",
  "/admin/autokit/video/search",
  "/admin/autokit/video/select",
  "/admin/autokit/video/settings",
  "/admin/autokit/video/vault",
] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 전용 시험 스택 DB 에 소유자 SQL 한 줄(admin.spec.ts 와 같은 대조). 하나라도 어긋나면 docker 를 부르기 전에 멈춘다 */
function stackSql(sql: string): string {
  const { config } = preflight();
  if (SHARED_PROJECT_IDS.includes(config.projectId)) throw new Error("공용 스택에서는 관리자 명단을 바꾸지 않습니다.");
  if (!/^claude-tester-[a-z0-9-]+$/.test(config.projectId)) throw new Error(`Tester 전용 스택(claude-tester-*)이 아닙니다: ${config.projectId}`);
  const container = `supabase_db_${config.projectId}`;
  const dbPort = dockerPortLookup(container, "5432/tcp");
  if (dbPort !== config.dbPort) throw new Error(`${container} 의 DB 포트(${dbPort})가 설정(${config.dbPort})과 다릅니다.`);
  return execFileSync("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql], { encoding: "utf8" }).trim();
}

const ACCOUNT = {
  email: `a11y-e2e-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}@marketing-office.test`,
  password: `A11y-${randomBytes(9).toString("base64url")}9`,
  id: "",
};
const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = () => process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

/** 앱(@supabase/ssr)과 같은 형식의 세션 쿠키를 브라우저에 넣는다(화면 로그인 대신, admin.spec.ts 와 같음) */
async function signIn(page: Page, baseURL: string) {
  const jar = new Map<string, string>();
  const sb = createServerClient(url(), key(), {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const c of list) {
          if (c.value) jar.set(c.name, c.value);
          else jar.delete(c.name);
        }
      },
    },
  });
  const r = await sb.auth.signInWithPassword({ email: ACCOUNT.email, password: ACCOUNT.password });
  if (r.error) throw r.error;
  await page.context().addCookies([...jar].map(([name, value]) => ({ name, value, url: baseURL })));
}

const setAdmin = (on: boolean) => {
  if (!UUID.test(ACCOUNT.id)) throw new Error("시험 계정 id 가 없습니다.");
  stackSql(on ? `insert into app.admins (user_id, note) values ('${ACCOUNT.id}', 'ADMIN-A11Y-REGRESSION-01 시험') on conflict do nothing` : `delete from app.admins where user_id = '${ACCOUNT.id}'`);
};

test.beforeAll(async () => {
  const admin = adminClient();
  expect((await admin.from("signup_allowlist").insert({ email: ACCOUNT.email, note: "ADMIN-A11Y-REGRESSION-01 합성 계정" })).error).toBeNull();
  const created = await admin.auth.admin.createUser({ email: ACCOUNT.email, password: ACCOUNT.password, email_confirm: true });
  if (created.error) throw created.error;
  ACCOUNT.id = created.data.user.id;
  setAdmin(true);
});

test.afterAll(async () => {
  if (ACCOUNT.id) setAdmin(false);
  await adminClient().from("signup_allowlist").delete().eq("email", ACCOUNT.email);
  if (UUID.test(ACCOUNT.id)) {
    // 관리자 열람 기록이 계정을 가리키면(고치기·지우기 막힘) 완전 삭제가 안 되므로 소프트 삭제(admin.spec.ts 와 같은 처리)
    const logs = Number(stackSql(`select count(*) from public.admin_access_log where admin_id = '${ACCOUNT.id}'`));
    const { error } = await adminClient().auth.admin.deleteUser(ACCOUNT.id, logs > 0);
    expect(error, "시험 계정 삭제").toBeNull();
    const again = await createClient(url(), key(), { auth: { persistSession: false } }).auth.signInWithPassword({ email: ACCOUNT.email, password: ACCOUNT.password });
    expect(again.error, "삭제한 계정으로 로그인이 되면 안 된다").not.toBeNull();
  }
});

/** 화면이 다 그려질 때까지(Suspense 「불러오는 중」이 사라지고 네트워크가 잠잠해질 때까지) — Tester 원본 대기 그대로 */
async function ready(page: Page) {
  await expect(page.locator("main:visible")).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator("main:visible")).not.toContainText("불러오는 중", { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => {});
}

test("자동화 도구 8종은 전체 메뉴 아래에 본문 폭을 확보한다", async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  await signIn(page, baseURL!);
  const routes = ["threads/posts/new", "insta/posts/new", "wordpress/write", "image/analyze",
    "video/analyze", "blog/write/ai-form", "tistory/write/ai-form", "audio", "audio/guide"];
  for (const route of routes) {
    await page.goto(`/admin/autokit/${route}`);
    const body = page.locator("main:visible > .autokit > div:last-child");
    await expect(body).toBeVisible();
    for (const width of [1280, 1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => body.evaluate((el) => {
        const box = (el.querySelector("[data-audio-workspace]") ?? el).getBoundingClientRect();
        const frame = el.parentElement!.getBoundingClientRect();
        const root = document.documentElement;
        return box.width >= frame.width * 0.9 && box.top - frame.top < 600 &&
          root.scrollWidth <= root.clientWidth + 1;
      }), { message: `${route} @${width} 본문 폭·시작 위치·가로 넘침` }).toBe(true);
    }
  }
});

test("관리자 전 화면 1440·390: 넘침 0, axe serious·critical 0, 활성 탭 1개, noindex", async ({ page, baseURL }) => {
  test.setTimeout(2_400_000);
  await signIn(page, baseURL!);
  const problems: string[] = [];
  for (const p of PAGES) {
    for (const w of [1440, 390]) {
      await page.setViewportSize({ width: w, height: w < 700 ? 844 : 900 });
      const res = await page.goto(p);
      await ready(page);
      const where = `${p} @${w}`;
      if ((res?.status() ?? 0) !== 200) problems.push(`${where}: HTTP ${res?.status()}`);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 1) problems.push(`${where}: 가로 넘침 ${over}px`);
      const ax = (await new AxeBuilder({ page }).analyze()).violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${v.id}(${v.nodes.length}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" ; ")})`);
      if (ax.length) problems.push(`${where}: axe ${ax.join(", ")}`);
      // 모바일에서 접혀 있어도 현재 위치는 전체 메뉴와 도구 서브(ADMIN-LEFTNAV-SECTIONS-01 둘째 칸)를 합쳐 하나만 있어야 한다.
      const current = await page.locator(':is(nav[aria-label="전체 메뉴"], nav[data-admin-subnav]) [aria-current="page"]').count();
      if (current !== 1) problems.push(`${where}: 전체 메뉴 활성 ${current}개(기대 1)`);
      const robots = await page.locator('meta[name="robots"]').getAttribute("content").catch(() => null);
      if (!robots || !/noindex/.test(robots)) problems.push(`${where}: noindex 없음(${robots})`);
    }
  }
  expect(problems, problems.join("\n")).toEqual([]);
});

/**
 * ADMIN-DATE-FOCUS-01(AGY ACCESSIBILITY-DATE-INPUT-REVIEW-01): 날짜칸 from/to 는 Tab 정지점이 연·월·일·달력 아이콘 4개다.
 * 아이콘에서 Chromium 이 칸의 :focus-visible 을 꺼도 네 정지점 모두 칸 테마별 외곽선(2px)이 보여야 한다.
 */
test("관리자 날짜칸 from/to: 연·월·일·달력 아이콘 정지점 모두 외곽선 유지", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await signIn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  const problems: string[] = [];
  const fields: [string, string[]][] = [
    ["/admin/inquiries", ["inq-from", "inq-to"]],
    ["/admin/usage", ["usage-from", "usage-to"]],
    ["/admin/audit", ["audit-from", "audit-to"]],
  ];
  for (const [p, ids] of fields) {
    await page.goto(p);
    await ready(page);
    for (const id of ids) {
      const input = page.locator(`#${id}`);
      await input.focus();
      const stops: string[] = [];
      for (let k = 0; k < 6; k++) {
        const s = await page.evaluate((target) => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el.id !== target) return null;
          const cs = getComputedStyle(el);
          return `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`;
        }, id);
        if (s === null) break;
        stops.push(s);
        await page.keyboard.press("Tab");
      }
      const where = `${p} #${id}`;
      const dark = await page.evaluate(() => document.documentElement.dataset.theme === "dark" ||
        (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches));
      const ring = dark ? "rgb(245, 158, 11)" : "rgb(180, 83, 9)";
      if (stops.length !== 4) problems.push(`${where}: 정지점 ${stops.length}개(${stops.join(" | ")})`);
      stops.forEach((s, i) => {
        if (s !== `solid 2px ${ring}`) problems.push(`${where} 정지점 ${i + 1}: ${s}`);
      });
    }
  }
  expect(problems, problems.join("\n")).toEqual([]);
});
