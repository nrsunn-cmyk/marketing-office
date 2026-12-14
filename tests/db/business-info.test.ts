// BUSINESS-INFO-ADMIN-01 (20261211027000): 공개 사업자 정보. 임시 기본값, 공개 전 숨김, 관리자만 수정, 열람 기록(합성 데이터)
import { beforeAll, expect, it } from "vitest";
import { asUser, createDb, expectDbError, one, seedOwner, type Db } from "./harness";

let db: Db;
let adminId: string;
let staffId: string;
type J = Record<string, unknown>;
const pub = (uid: string | null = null) => asUser(db, uid, (tx) => one<{ r: J | null }>(tx, "select public.public_business_info() as r")).then((x) => x.r);
const read = (uid: string | null = adminId) => asUser(db, uid, (tx) => one<{ r: J }>(tx, "select public.admin_business_info() as r")).then((x) => x.r);
const FIELDS = { company_name: "합성 상회", ceo_name: "김합성", business_number: "123-45-67890", address: "서울특별시 합성구 1", phone: "02-1234-5678", email: "help@example.test" };
type In = typeof FIELDS & { published: boolean; revision: number };
const save = (o: Partial<Omit<In, "phone" | "email">> & { phone?: string | null; email?: string | null } = {}, uid: string | null = adminId) =>
  read().then((cur) => {
    const v = { ...FIELDS, published: false, revision: Number(cur.revision), ...o };
    return asUser(db, uid, (tx) =>
      one<{ r: number }>(tx, "select public.admin_save_business_info($1, $2, $3, $4, $5, $6, $7, $8) as r",
        [v.company_name, v.ceo_name, v.business_number, v.address, v.phone, v.email, v.published, v.revision])).then((x) => x.r);
  });

beforeAll(async () => {
  db = await createDb();
  adminId = (await seedOwner(db, "bi-admin@example.test")).userId;
  staffId = (await seedOwner(db, "bi-staff@example.test")).userId;
  await db.query("insert into app.admins (user_id, note) values ($1, '합성')", [adminId]);
}, 60_000);

it("임시 기본값이 들어 있고, 공개를 켜기 전에는 공개 조회가 null 이다", async () => {
  expect(await read()).toMatchObject({
    company_name: "(주)나다움(임시)", ceo_name: "홍길동", business_number: "000-00-00000", address: "서울특별시 (임시 주소)",
    phone: "02-0000-0000", email: "contact@example.com", published: false, revision: 1, provisional: true,
  });
  expect(await pub()).toBeNull();
  expect(await pub(staffId)).toBeNull();
});

it("관리자만 읽고 고친다. 표는 아무도 직접 못 본다", async () => {
  for (const uid of [null, staffId]) {
    await expectDbError(read(uid), uid ? /FORBIDDEN/ : /permission denied/);
    await expectDbError(asUser(db, uid, (tx) => tx.query("select public.admin_save_business_info('a','b','1234567890','c',null,null,false,1)")), uid ? /FORBIDDEN/ : /permission denied/);
    await expectDbError(asUser(db, uid, (tx) => tx.query("select * from app.business_info")), /permission denied/);
  }
});

it("검증: 판이 다르면 CONFLICT, 칸마다 형식을 보고, 임시 등록번호로는 공개할 수 없다", async () => {
  const rev = Number((await read()).revision);
  await expectDbError(save({ revision: rev + 5 }), /CONFLICT/);
  await expectDbError(save({ company_name: "  " }), /VALIDATION: 상호/);
  await expectDbError(save({ ceo_name: "가".repeat(51) }), /VALIDATION: 대표자/);
  for (const n of ["12345", "123-45-6789a", "1234567890123"]) await expectDbError(save({ business_number: n }), /VALIDATION: 사업자등록번호/);
  await expectDbError(save({ address: "" }), /VALIDATION: 사업장 주소/);
  for (const p of ["02-12", "전화 02-1234-5678", "0212345678901234"]) await expectDbError(save({ phone: p }), /VALIDATION: 문의 전화/);
  for (const e of ["help", "a@b", "a b@c.d"]) await expectDbError(save({ email: e }), /VALIDATION: 문의 이메일/);
  await expectDbError(save({ business_number: "0000000000", published: true }), /VALIDATION: 임시 사업자등록번호/);
  expect((await read()).revision).toBe(rev); // 하나도 저장되지 않았다
});

it("저장하면 다듬어 넣고, 공개를 켜면 공개 조회에 나오며, 바뀐 칸 이름만 기록한다", async () => {
  const rev = await save({ business_number: "1234567890", phone: " ", email: " Help@Example.TEST ", published: true });
  const r = await read();
  expect(r).toMatchObject({ ...FIELDS, phone: null, email: "help@example.test", published: true, revision: rev, provisional: false });
  const shown = { ...FIELDS, phone: null, email: "help@example.test" };
  expect(await pub()).toEqual(shown);
  expect(await pub(staffId)).toEqual(shown);
  const log = await one<{ params: J }>(db, "select params from public.admin_access_log where rpc = 'admin_save_business_info' order by seq desc limit 1");
  expect(log.params).toEqual({ revision: rev, published: true, changed: ["address", "business_number", "ceo_name", "company_name", "email", "phone", "published"] });
  await save({ phone: "02-1234-5678", published: false }); // 공개를 끄면 다시 숨는다
  expect(await pub()).toBeNull();
  const log2 = await one<{ params: J }>(db, "select params from public.admin_access_log where rpc = 'admin_save_business_info' order by seq desc limit 1");
  expect(log2.params).toMatchObject({ published: false, changed: ["phone", "published"] });
});
