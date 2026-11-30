// SRC-URL-HOST-IMPL-01: 자료·출처 주소 규칙에 "호스트 필수"를 더한 20261130012200(원래 후보 20261124010000) 시험.
// 1) 도우미 app.source_url_ok 판정이 설계 대조표(35종)와 같고, 서버(z.url)가 받는 값은 새로 거절하지 않는다.
// 2) 브라우저 역할의 자료 직접 insert·출처 RPC·전략 사실 검사가 호스트 없는 주소를 거절하고 정상 주소는 받는다.
// 3) 권한과 제약 상태: anon 실행 불가, authenticated 실행 가능(CHECK 가 쓰는 사람 권한으로 부르므로 필수), 두 제약 validated.
import { describe, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner } from "./harness";

// [주소, 서버 z.url 판정, 이 규칙 판정] — 설계 SRC-URL-HOST-DESIGN-01 compare-result.json 과 같다
const CASES: Array<[string, boolean, boolean]> = [
  ["https://", false, false],
  ["http://", false, false],
  ["https:///", false, false],
  ["https:////", false, false],
  ["https://?q=1", false, false],
  ["https://#frag", false, false],
  ["https:// ", false, false],
  ["https://\t", false, false],
  ["https://\\", false, false],
  ["https:///?x", false, false],
  ["https://example.com", true, true],
  ["http://example.com/a?b=1#c", true, true],
  ["https://a.b", true, true],
  ["https://example.com:8443/x", true, true],
  ["https://localhost", true, true],
  ["https://127.0.0.1/", true, true],
  ["https://[::1]/", true, true],
  ["https://한글.kr/경로", true, true],
  ["https://xn--bj0bj06e.kr/", true, true],
  ["https://example.com/a b", true, true],
  ["https://user:pw@example.com/", true, true],
  ["https://@example.com", true, true],
  ["https:///example.com", true, true],
  ["https:\\\\example.com", false, false],
  ["https://\\example.com", true, true],
  ["https://:80", false, true],
  ["https://:80/x", false, true],
  ["https://.", true, true],
  ["https://..", true, true],
  ["HTTPS://example.com", true, false],
  ["https:example.com", false, false],
  ["https:/example.com", false, false],
  ["https://ex ample.com", false, true],
  ["https://%20", false, true],
  ["https://exa%mple.com", false, true],
];
const CHECK_VIOLATION = /violates check constraint/;
const EMPTY_HOST = ["https://", "http://", "https:///", "https://?q=1", "https://#frag", "https:// "];

describe("20261130012200 자료·출처 주소 호스트 필수", () => {
  it("도우미 판정이 대조표 35종과 같고 서버가 받는 값은 새로 거절하지 않는다", async () => {
    const db = await createDb();
    expect(CASES.length).toBe(35);
    for (const [url, server, expected] of CASES) {
      const got = (await one<{ ok: boolean }>(db, "select app.source_url_ok($1) as ok", [url])).ok;
      expect(got, JSON.stringify(url)).toBe(expected);
      // 대소문자(HTTPS://)는 지금 규칙과 같이 거절한다 — 원래 있던 차이
      if (server && url !== "HTTPS://example.com") expect(got, `서버 통과 ${JSON.stringify(url)}`).toBe(true);
    }
    // 기준 사례(정규식 이스케이프가 깨지면 여기서 드러난다)
    expect((await one<{ ok: boolean }>(db, "select app.source_url_ok('https://') as ok")).ok).toBe(false);
    expect((await one<{ ok: boolean }>(db, "select app.source_url_ok($1) as ok", ["https://\\example.com"])).ok).toBe(true);
    expect((await one<{ ok: boolean }>(db, "select app.source_url_ok($1) as ok", ["https://\\"])).ok).toBe(false);
    // r2(Tester QA-SRC-URL-HOST-PG17-01 경미 1): 서버(WHATWG)는 탭·LF·CR 을 지우고 읽으므로 스킴 뒤에 끼어도 호스트가 있으면 받는다
    for (const u of ["https://\texample.com", "https://\nexample.com", "https://\rexample.com", "https://\t/example.com", "https://\r\n/example.com"]) {
      expect(URL.canParse(u), `서버 기준 ${JSON.stringify(u)}`).toBe(true);
      expect((await one<{ ok: boolean }>(db, "select app.source_url_ok($1) as ok", [u])).ok, JSON.stringify(u)).toBe(true);
    }
    for (const u of ["https://\t", "https://\n", "https://\r\n", "https://\t?q", "https://\t#x"]) {
      expect((await one<{ ok: boolean }>(db, "select app.source_url_ok($1) as ok", [u])).ok, JSON.stringify(u)).toBe(false);
    }
  }, 180_000);

  it("자료 직접 insert·출처 RPC·전략 검사가 빈 호스트를 거절하고 정상 주소는 받는다", async () => {
    const db = await createDb();
    const f = await seedOwner(db, "suh-impl@example.test");
    for (const u of EMPTY_HOST) {
      await expectDbError(
        asUser(db, f.userId, (tx) =>
          tx.query("insert into source_assets (workspace_id, project_id, kind, url) values ($1, $2, 'url', $3)", [f.workspaceId, f.projectA, u]),
        ),
        CHECK_VIOLATION,
      );
      await expectDbError(
        asUser(db, f.userId, (tx) => tx.query("select public.add_research_source($1, $2, '제목', now())", [f.projectA, u])),
        CHECK_VIOLATION,
      );
    }
    await asUser(db, f.userId, (tx) =>
      tx.query("insert into source_assets (workspace_id, project_id, kind, url) values ($1, $2, 'url', 'https://example.com/a')", [f.workspaceId, f.projectA]),
    );
    await asUser(db, f.userId, (tx) => tx.query("select public.add_research_source($1, 'https://example.com/b', '제목', now())", [f.projectA]));
    // 앱은 trim 만 하고 원문을 저장한다: 스킴 뒤 탭이 낀 주소도 저장되어야 한다(r2)
    await asUser(db, f.userId, (tx) => tx.query("select public.add_research_source($1, $2, '제목', now())", [f.projectA, "https://\texample.com/t"]));
    await asUser(db, f.userId, (tx) =>
      tx.query("insert into source_assets (workspace_id, project_id, kind, url) values ($1, $2, 'url', $3)", [f.workspaceId, f.projectA, "https://\nexample.com/t"]),
    );
    // 주소 없는 자료(메모)는 그대로 저장된다(url is null 갈래)
    await asUser(db, f.userId, (tx) =>
      tx.query("insert into source_assets (workspace_id, project_id, kind, text_content) values ($1, $2, 'text', '메모')", [f.workspaceId, f.projectA]),
    );
    // 2000자 제한 유지
    await expectDbError(
      asUser(db, f.userId, (tx) => tx.query("select public.add_research_source($1, $2, '제목', now())", [f.projectA, `https://example.com/${"a".repeat(2000)}`])),
      CHECK_VIOLATION,
    );

    const facts = (url: string) => JSON.stringify([{ section: "goals", text: "사실", sources: [{ kind: "url", url }] }]);
    const call = (url: string) =>
      db.query("select app.check_strategy_facts($1::jsonb, $2, 1, $3, $4)", [facts(url), f.profileA1, f.workspaceId, f.projectA]);
    for (const u of EMPTY_HOST) await expectDbError(call(u), /SOURCE_MISMATCH/);
    await call("https://example.com/c");
  }, 180_000);

  it("권한과 제약 상태", async () => {
    const db = await createDb();
    const g = await one<{ anon: boolean; auth: boolean; pub: boolean; definer: boolean; path: string[] }>(
      db,
      `select has_function_privilege('anon', 'app.source_url_ok(text)', 'execute') as anon,
              has_function_privilege('authenticated', 'app.source_url_ok(text)', 'execute') as auth,
              exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                       where p.oid = 'app.source_url_ok(text)'::regprocedure and a.grantee = 0) as pub,
              (select prosecdef from pg_proc where oid = 'app.source_url_ok(text)'::regprocedure) as definer,
              (select proconfig from pg_proc where oid = 'app.source_url_ok(text)'::regprocedure) as path`,
    );
    expect(g.anon).toBe(false);
    expect(g.pub).toBe(false);
    expect(g.auth).toBe(true); // 직접 insert 하는 자료 표의 CHECK 에 필요
    expect(g.definer).toBe(false);
    expect(g.path).toEqual(['search_path=""']);
    for (const c of ["source_assets_url_check", "research_sources_url_check"]) {
      const r = await one<{ d: string; v: boolean }>(db, "select pg_get_constraintdef(oid) as d, convalidated as v from pg_constraint where conname = $1", [c]);
      expect(r.d, c).toContain("source_url_ok");
      expect(r.v, c).toBe(true);
    }
    // 전략 사실 검사는 여전히 로그인 역할이 직접 부를 수 없다
    expect(
      (await one<{ x: boolean }>(db, "select has_function_privilege('authenticated', 'app.check_strategy_facts(jsonb, uuid, integer, uuid, uuid)', 'execute') as x")).x,
    ).toBe(false);
  }, 180_000);
});
