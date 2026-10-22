import { managedMessageAllowance } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { tenancy } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";

/*
 * Backlog 13.7 — monthly limits on the managed senders (Academorix's own SMS / WhatsApp accounts).
 * BYO accounts are the academy's own bill and are never limited. Usage is counted from the delivery
 * log (units for SMS, one per WhatsApp message), so there is no counter to drift. The limit is the
 * academy plan's `managedMessagesPerMonth` per channel (row 20.40; `null` = unlimited).
 */
export type ManagedChannel = "sms" | "whatsapp";

export interface ManagedUsage {
  channel: ManagedChannel;
  used: number;
  /** The plan's monthly allowance on this channel; null = unlimited. */
  limit: number | null;
}

/** The managed-sender allowance of a tenant's plan (from tenancy; the tenant id is server-side). */
export async function managedLimit(tenantId: string): Promise<number | null> {
  const { plan } = await tenancy.planLimits({
    authData: authAs({ tenantID: tenantId, name: "Messaging quota" }),
  });
  return managedMessageAllowance(plan);
}

/** Managed sends this calendar month (UTC) in the current tenant (inside `withTenant`). */
export async function managedUsed(em: EntityManager, channel: ManagedChannel): Promise<number> {
  const rows = await em.execute<{ used: string }[]>(
    `SELECT COALESCE(SUM(COALESCE(units, 1)), 0)::text AS used FROM deliveries
      WHERE channel = ? AND account_model = 'managed' AND status IN ('sent', 'delivered')
        AND created_at >= date_trunc('month', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc'
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [channel],
  );
  return Number(rows[0]?.used ?? 0);
}

export async function managedUsage(
  em: EntityManager,
  limit: number | null,
): Promise<ManagedUsage[]> {
  return Promise.all(
    (["sms", "whatsapp"] as const).map(async (channel) => ({
      channel,
      used: await managedUsed(em, channel),
      limit,
    })),
  );
}

export const overQuota = (used: number, limit: number | null) => limit !== null && used >= limit;
