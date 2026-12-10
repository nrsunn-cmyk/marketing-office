/**
 * ASSET-LIB-02: 자료실 개편 DB(20261209001000_asset_library_v2) 시험.
 * 형식 18가지·50MB·업무실 500MB, 분류 자동 계산, 이름 바꾸기, 휴지통·되살리기·영구 삭제, 저장소 delete 정책.
 * 저장소는 shim 의 storage.objects(RLS 켜짐)로 흉내 낸다. 모든 값은 합성이다.
 */
import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { sourceConfirmMessage, sourceReserveMessage } from "@/domain/assets/direct-upload";
import { ALLOWED_TYPES, type AllowedMime } from "@/domain/assets/file-check";
import { asUser, createDb, expectDbError, one, seedOwner, type Db, type Fixture, type Tx } from "./harness";

let db: Db;
let a: Fixture;
let b: Fixture;
let secret: string;

beforeAll(async () => {
  db = await createDb();
  a = await seedOwner(db, "asset-lib-a@example.test");
  b = await seedOwner(db, "asset-lib-b@example.test");
  secret = (await one<{ value: string }>(db, "select value from app.server_secrets where name = 'source_asset_signing'")).value;
}, 60_000);

const asA = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, a.userId, fn);
const asB = <T>(fn: (tx: Tx) => Promise<T>) => asUser(db, b.userId, fn);
const sign = (purpose: string, message: string) => {
  const at = Date.now();
  return { at, sig: createHmac("sha256", secret).update(`${purpose}|${message}|${at}`, "utf8").digest("hex") };
};
const SHA = "e".repeat(64);

/** 예약 → 저장소에 넣기 → 확정. 만든 자료 id·경로 */
async function upload(f: Fixture, fileName: string, mime: string, size = 2048) {
  const x = { clientId: null, projectId: f.projectA, size, mime, fileName };
  const g = sign("source_reserve", sourceReserveMessage(x));
  return asUser(db, f.userId, async (tx) => {
    const u = await one<{ upload_id: string; object_key: string }>(tx, "select * from reserve_source_upload($1, $2, $3, $4, $5, $6, $7)", [
      x.clientId, x.projectId, fileName, size, mime, g.at, g.sig,
    ]);
    await tx.query("insert into storage.objects (bucket_id, name, owner, metadata) values ('source-assets', $1, $2, $3::jsonb)", [
      u.object_key, f.userId, JSON.stringify({ size, mimetype: mime }),
    ]);
    const c = sign("source_confirm", sourceConfirmMessage(u.upload_id, SHA));
    await tx.query("select confirm_source_upload($1, $2, $3, $4)", [u.upload_id, SHA, c.at, c.sig]);
    return { id: u.upload_id, key: u.object_key };
  });
}
const reserveOnly = (f: Fixture, fileName: string, mime: string, size: number) => {
  const x = { clientId: null, projectId: f.projectA, size, mime, fileName };
  const g = sign("source_reserve", sourceReserveMessage(x));
  return asUser(db, f.userId, (tx) => tx.query("select * from reserve_source_upload($1, $2, $3, $4, $5, $6, $7)", [x.clientId, x.projectId, fileName, size, mime, g.at, g.sig]));
};
const addText = (f: Fixture, text: string, title: string | null = null) =>
  one<{ id: string }>(db, "insert into source_assets (workspace_id, project_id, kind, file_name, text_content, upload_status) values ($1, $2, 'text', $3, $4, 'stored') returning id", [f.workspaceId, f.projectA, title, text]).then((r) => r.id);
const addUrl = (f: Fixture, url: string) =>
  one<{ id: string }>(db, "insert into source_assets (workspace_id, project_id, kind, url, upload_status) values ($1, $2, 'url', $3, 'stored') returning id", [f.workspaceId, f.projectA, url]).then((r) => r.id);
const row = (id: string) =>
  one<{ category: string; display_name: string | null; file_name: string | null; text_content: string | null; deleted: boolean; purged: boolean }>(
    db, "select category, display_name, file_name, text_content, deleted_at is not null as deleted, purged_at is not null as purged from source_assets where id = $1", [id]);
const call = (f: Fixture, fn: string, id: string) => asUser(db, f.userId, (tx) => tx.query(`select ${fn}($1)`, [id]));
const removeObject = (f: Fixture, key: string) =>
  asUser(db, f.userId, (tx) => tx.query<{ name: string }>("delete from storage.objects where bucket_id = 'source-assets' and name = $1 returning name", [key]));

describe("형식·용량", () => {
  it("18가지 형식 모두 예약·확정되고 분류가 자동으로 정해진다", async () => {
    const expected: Record<string, string> = { image: "image", audio: "audio", video: "video" };
    for (const mime of Object.keys(ALLOWED_TYPES) as AllowedMime[]) {
      const ext = ALLOWED_TYPES[mime].extensions[0];
      const { id, key } = await upload(a, `시험.${ext}`, mime);
      expect(key.endsWith(`/original.${ext}`)).toBe(true);
      const cat = expected[mime.split("/")[0]] ?? (["application/zip"].includes(mime) ? "file" : "document");
      expect((await row(id)).category, mime).toBe(cat);
    }
  });

  it("글(메모)은 문서, 링크는 파일로 분류", async () => {
    expect((await row(await addText(a, "회사 소개"))).category).toBe("document");
    expect((await row(await addUrl(a, "https://example.test/a"))).category).toBe("file");
  });

  it("50MB 정각은 통과, 1바이트 넘으면 TOO_LARGE, SVG·HTML 은 거절", async () => {
    const f = await seedOwner(db, "asset-lib-size@example.test");
    await reserveOnly(f, "큰영상.mp4", "video/mp4", 52428800);
    await expectDbError(reserveOnly(f, "큰영상.mp4", "video/mp4", 52428801), /TOO_LARGE/);
    await expectDbError(reserveOnly(f, "그림.svg", "image/svg+xml", 10), /UNSUPPORTED_TYPE/);
    await expectDbError(reserveOnly(f, "a.html", "text/html", 10), /UNSUPPORTED_TYPE/);
    await expectDbError(reserveOnly(f, "확장자틀림.mp3", "video/mp4", 10), /TYPE_MISMATCH/);
  });

  it("업무실 500MB: 저장된 파일(휴지통 포함)+진행 중 예약+이번 파일이 넘으면 QUOTA_EXCEEDED, 영구 삭제하면 다시 올라간다", async () => {
    const f = await seedOwner(db, "asset-lib-quota@example.test");
    const big = 50 * 1024 * 1024;
    const ids: { id: string; key: string }[] = [];
    for (let i = 0; i < 10; i++) ids.push(await upload(f, `영상${i}.mp4`, "video/mp4", big)); // 정확히 500MB
    await expectDbError(reserveOnly(f, "하나더.txt", "text/plain", 1), /QUOTA_EXCEEDED/);
    await call(f, "trash_source_asset", ids[0].id);
    await expectDbError(reserveOnly(f, "하나더.txt", "text/plain", 1), /QUOTA_EXCEEDED/); // 휴지통도 저장소를 쓴다
    await removeObject(f, ids[0].key);
    await call(f, "purge_source_asset", ids[0].id);
    await reserveOnly(f, "하나더.txt", "text/plain", 1);
  });
});

describe("이름 바꾸기", () => {
  it("파일: 확장자를 빼면 원래 확장자를 붙인다, 맞는 확장자는 그대로, 표시 이름도 바뀐다", async () => {
    const { id } = await upload(a, "원래이름.pdf", "application/pdf");
    expect(await asA((tx) => one(tx, "select rename_source_asset($1, $2) as n", [id, "  회사 소개서  "]))).toEqual({ n: "회사 소개서.pdf" });
    expect(await asA((tx) => one(tx, "select rename_source_asset($1, $2) as n", [id, "보고서.PDF"]))).toEqual({ n: "보고서.PDF" });
    expect((await row(id)).display_name).toBe("보고서.PDF");
    await expectDbError(asA((tx) => tx.query("select rename_source_asset($1, '')", [id])), /VALIDATION: 파일 이름을 적어/);
    await expectDbError(asA((tx) => tx.query("select rename_source_asset($1, 'a/b')", [id])), /VALIDATION/);
    await expectDbError(asA((tx) => tx.query("select rename_source_asset($1, $2)", [id, "가".repeat(197)])), /VALIDATION: 이름은 200자/);
  });

  it("메모·링크: 이름을 주면 그 이름, 비우면 원래 표시로", async () => {
    const t = await addText(a, "첫 줄 메모 내용");
    await asA((tx) => tx.query("select rename_source_asset($1, '회의 메모')", [t]));
    expect((await row(t)).display_name).toBe("회의 메모");
    await asA((tx) => tx.query("select rename_source_asset($1, '')", [t]));
    expect((await row(t)).display_name).toBe("첫 줄 메모 내용");
  });

  it("남의 자료·휴지통 자료·로그인 없음은 거절", async () => {
    const t = await addText(a, "a 메모");
    await expectDbError(asB((tx) => tx.query("select rename_source_asset($1, 'x')", [t])), /NOT_FOUND: 자료/);
    await expectDbError(asUser(db, null, (tx) => tx.query("select rename_source_asset($1, 'x')", [t])), /permission denied/);
    await call(a, "trash_source_asset", t);
    await expectDbError(asA((tx) => tx.query("select rename_source_asset($1, 'x')", [t])), /INVALID_TRANSITION: 휴지통/);
  });
});

describe("휴지통·되살리기·영구 삭제", () => {
  it("휴지통 → 되살리기 → 다시 휴지통 → 기록 먼저 닫고 파일 지우기, 기록 줄은 남는다", async () => {
    const { id, key } = await upload(a, "지울파일.png", "image/png");
    await call(a, "trash_source_asset", id);
    expect(await row(id)).toMatchObject({ deleted: true, purged: false });
    await expectDbError(call(a, "trash_source_asset", id), /INVALID_TRANSITION: 이미 휴지통/);
    await call(a, "restore_source_asset", id);
    expect(await row(id)).toMatchObject({ deleted: false, purged: false });
    await expectDbError(call(a, "restore_source_asset", id), /INVALID_TRANSITION/);
    await expectDbError(call(a, "purge_source_asset", id), /INVALID_TRANSITION: 휴지통에 있는 자료만/);
    await call(a, "trash_source_asset", id);
    // 20261210001000: 파일이 남아 있어도 기록을 먼저 닫는다. 닫힌 뒤에는 되살리기가 거절된다(파일 없는 자료가 돌아오지 않음)
    await call(a, "purge_source_asset", id);
    expect(await row(id)).toMatchObject({ deleted: true, purged: true, file_name: "지울파일.png" });
    await expectDbError(call(a, "restore_source_asset", id), /INVALID_TRANSITION/);
    await expectDbError(call(a, "purge_source_asset", id), /INVALID_TRANSITION/);
    // 남은 파일은 목록 RPC 로 찾고, 영구 삭제한 내 파일이라 지울 수 있다. 지운 뒤에는 목록에서 빠진다
    const left = () => asUser(db, a.userId, (tx) => tx.query<{ k: string }>("select list_purged_source_files() as k")).then((r) => r.rows.map((x) => x.k));
    expect(await left()).toContain(key);
    expect(await asUser(db, b.userId, (tx) => tx.query("select list_purged_source_files()")).then((r) => r.rows)).toHaveLength(0);
    expect((await removeObject(b, key)).rows).toHaveLength(0);
    expect((await removeObject(a, key)).rows).toHaveLength(1);
    expect(await left()).not.toContain(key);
  });

  it("메모 영구 삭제는 내용을 비운다", async () => {
    const t = await addText(a, "개인 정보가 든 메모");
    await call(a, "trash_source_asset", t);
    await call(a, "purge_source_asset", t);
    expect(await row(t)).toMatchObject({ purged: true, text_content: "" });
  });

  it("남의 자료는 휴지통·되살리기·영구 삭제 모두 NOT_FOUND", async () => {
    const t = await addText(a, "a 의 메모");
    for (const fn of ["trash_source_asset", "restore_source_asset", "purge_source_asset"]) {
      await expectDbError(call(b, fn, t), /NOT_FOUND: 자료/);
    }
  });

  it("사용자가 직접 휴지통 칸을 바꾸거나 휴지통 상태로 넣을 수 없다, 영구 삭제한 줄은 고칠 수 없다", async () => {
    const t = await addText(a, "직접 바꾸기 시험");
    await expectDbError(asA((tx) => tx.query("update source_assets set deleted_at = now() where id = $1", [t])), /FORBIDDEN: 휴지통/);
    await expectDbError(
      asA((tx) => tx.query("insert into source_assets (workspace_id, project_id, kind, text_content, upload_status, deleted_at) values ($1, $2, 'text', 'x', 'stored', now())", [a.workspaceId, a.projectA])),
      /FORBIDDEN: 휴지통/,
    );
    await call(a, "trash_source_asset", t);
    await expectDbError(asA((tx) => tx.query("update source_assets set deleted_at = null where id = $1", [t])), /FORBIDDEN: 휴지통/);
    await call(a, "purge_source_asset", t);
    await expectDbError(asA((tx) => tx.query("update source_assets set file_name = '되살림' where id = $1", [t])), /INVALID_TRANSITION: 영구 삭제한/);
  });
});

describe("저장소 delete 정책", () => {
  it("휴지통에 있는 내 파일만 지워진다: 휴지통 아님·남의 파일은 0건", async () => {
    const { id, key } = await upload(a, "정책.pdf", "application/pdf");
    expect((await removeObject(a, key)).rows).toHaveLength(0);
    await call(a, "trash_source_asset", id);
    expect((await removeObject(b, key)).rows).toHaveLength(0);
    expect((await removeObject(a, key)).rows).toHaveLength(1);
  });
});
