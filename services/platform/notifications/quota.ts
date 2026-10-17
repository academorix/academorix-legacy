import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * Backlog 13.7 — monthly limits on the managed senders (Academorix's own SMS / WhatsApp accounts).
 * BYO accounts are the academy's own bill and are never limited. Usage is counted from the delivery
 * log (units for SMS, one per WhatsApp message), so there is no counter to drift.
 * shortcut: one platform-wide default per channel; a per-academy override (plan entitlement) is the
 * next slice — change `MANAGED_MONTHLY_LIMITS` into a lookup then.
 */
export type ManagedChannel = "sms" | "whatsapp";

export const MANAGED_MONTHLY_LIMITS: Record<ManagedChannel, number> = { sms: 1000, whatsapp: 1000 };

export interface ManagedUsage {
  channel: ManagedChannel;
  used: number;
  limit: number;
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

export async function managedUsage(em: EntityManager): Promise<ManagedUsage[]> {
  return Promise.all(
    (["sms", "whatsapp"] as const).map(async (channel) => ({
      channel,
      used: await managedUsed(em, channel),
      limit: MANAGED_MONTHLY_LIMITS[channel],
    })),
  );
}

export const overQuota = (used: number, channel: ManagedChannel) =>
  used >= MANAGED_MONTHLY_LIMITS[channel];
