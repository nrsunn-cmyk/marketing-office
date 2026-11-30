import "server-only";
import { cache } from "react";
import { fail, ok, type Result } from "@/server/result";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { DEV_PROJECT, DEV_TABS, type DevTabHref } from "./contract";
import { devDbFail } from "./server";

export interface DevApprovalDelivery {
  key: string;
  taskKey: string | null;
  role: string;
  status: "approved" | "rejected";
  decidedAt: string;
  acknowledgedAt: string | null;
}

type ApprovalRpc = "admin_dev_tab_counts" | "admin_dev_approval_deliveries";
type RpcClient = {
  rpc: (name: ApprovalRpc, args: { p_project: string }) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
};

async function readApproval<T>(name: ApprovalRpc, validate: (data: unknown) => data is T): Promise<Result<T>> {
  const db = (await createSupabaseServerClient()) as unknown as RpcClient;
  const { data, error } = await db.rpc(name, { p_project: DEV_PROJECT });
  if (error) return devDbFail(name, error);
  return validate(data) ? ok(data) : fail("ERROR", "승인 현황을 읽지 못했습니다.");
}

function isTabCounts(data: unknown): data is Record<DevTabHref, number> {
  if (typeof data !== "object" || data === null) return false;
  const counts = data as Record<string, unknown>;
  return DEV_TABS.every(({ href }) => typeof counts[href] === "number" && Number.isSafeInteger(counts[href]) && counts[href] >= 0);
}

function isDeliveryList(data: unknown): data is DevApprovalDelivery[] {
  return Array.isArray(data) && data.every((entry) => entry && typeof entry === "object" &&
    typeof entry.key === "string" && (entry.taskKey === null || typeof entry.taskKey === "string") &&
    typeof entry.role === "string" && (entry.status === "approved" || entry.status === "rejected") &&
    typeof entry.decidedAt === "string" && (entry.acknowledgedAt === null || typeof entry.acknowledgedAt === "string"));
}

export const getDevTabCounts = cache(() => readApproval("admin_dev_tab_counts", isTabCounts));
export const listDevApprovalDeliveries = cache(() => readApproval("admin_dev_approval_deliveries", isDeliveryList));
