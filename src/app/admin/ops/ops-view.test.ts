import { describe, expect, it } from "vitest";
import type { AdminOpsStatus } from "@/features/admin/batch1";
import { opsItems, opsSummary } from "./ops-view";

const base = (): AdminOpsStatus => ({
  checkedAt: "2026-11-29T01:00:00Z",
  migrations: { count: 52, latest: "20261129001000" },
  scheduleRunner: { installed: true, active: true, lastRunAt: "2026-11-29T00:59:00Z", lastStatus: "succeeded", failed24h: 0 },
  schedules: { waiting: 2, overdue10min: 0, due: 0 },
  inquirySigning: { dbKeyPresent: true, appKeyPresent: true, keysMatch: true },
  inquiryIntake: { enabled: true, hasFallback: false, updatedAt: null },
  publicInquiries: { new: 0, total: 10, lastReceivedAt: "2026-11-28T03:00:00Z" },
  accounts: { users: 3, admins: 1, allowlistPending: 1 },
});
const item = (s: AdminOpsStatus, key: string) => opsItems(s).find((i) => i.key === key)!;

describe("운영 상태판 항목(ADMIN-BATCH1-UI-01)", () => {
  it("모두 정상이면 요약은 정상, 서명 키는 일치", () => {
    const s = base();
    expect(item(s, "signing")).toMatchObject({ value: "일치", tone: "ok" });
    expect(opsSummary(opsItems(s))).toEqual({ tone: "ok", text: "모두 정상입니다." });
  });

  it("키 불일치·키 없음은 바로 고칠 것", () => {
    const s = base();
    s.inquirySigning = { dbKeyPresent: true, appKeyPresent: true, keysMatch: false };
    expect(item(s, "signing")).toMatchObject({ value: "불일치", tone: "danger" });
    s.inquirySigning = { dbKeyPresent: true, appKeyPresent: false, keysMatch: null };
    expect(item(s, "signing").note).toContain("서버(Vercel)");
    s.inquirySigning = { dbKeyPresent: false, appKeyPresent: true, keysMatch: null };
    expect(item(s, "signing").note).toContain("DB에 키가 없습니다");
    expect(opsSummary(opsItems(s))).toMatchObject({ tone: "danger", text: "바로 고칠 것 1개: 상담 서명 키" });
  });

  it("접수 끔: 대체 연락처 있으면 살펴볼 것, 없으면 바로 고칠 것", () => {
    const s = base();
    s.inquiryIntake = { enabled: false, hasFallback: true, updatedAt: null };
    expect(item(s, "intake")).toMatchObject({ value: "쉬는 중", tone: "warn" });
    s.inquiryIntake = { enabled: false, hasFallback: false, updatedAt: null };
    expect(item(s, "intake").tone).toBe("danger");
  });

  it("예약 실행기: 없음은 참고, 꺼짐은 바로 고칠 것, 실패는 살펴볼 것", () => {
    const s = base();
    s.scheduleRunner = { installed: false };
    expect(item(s, "runner")).toMatchObject({ value: "설치 안 됨", tone: "info" });
    s.scheduleRunner = { installed: true, active: false, lastRunAt: null, lastStatus: null, failed24h: 0 };
    expect(item(s, "runner").tone).toBe("danger");
    s.scheduleRunner = { installed: true, active: true, lastRunAt: null, lastStatus: "failed", failed24h: 3 };
    expect(item(s, "runner")).toMatchObject({ value: "24시간 실패 3회", tone: "warn" });
  });

  it("밀린 예약·신규 상담은 살펴볼 것, 관리자 0명은 바로 고칠 것, migration 표 없음은 확인 불가", () => {
    const s = base();
    s.schedules = { waiting: 5, overdue10min: 2, due: 1 };
    s.publicInquiries = { new: 4, total: 14, lastReceivedAt: null };
    expect(item(s, "schedules")).toMatchObject({ value: "10분 넘게 밀림 2건", tone: "warn" });
    expect(item(s, "inquiries")).toMatchObject({ value: "신규 4건", tone: "warn" });
    expect(opsSummary(opsItems(s)).tone).toBe("warn");
    s.accounts = { users: 1, admins: 0, allowlistPending: 0 };
    expect(item(s, "accounts").tone).toBe("danger");
    s.migrations = null;
    expect(item(s, "migrations").value).toBe("확인 불가");
  });

  it("시각은 한국 시각으로 보인다", () => {
    expect(item(base(), "inquiries").note).toContain("2026-11-28 12:00");
  });
});
