import {
  isChildSafetyNotice,
  managedMessageAllowance,
  TEXT_POLICY,
  type NotificationIntent,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { tenancy } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";

/*
 * Backlog 13.7 — monthly limits on the managed senders (Academorix's own SMS / WhatsApp accounts).
 * BYO accounts are the academy's own bill and are never limited. Usage is counted from the delivery
 * log (units for SMS, one per WhatsApp message), so there is no counter to drift. The limit is the
 * academy plan's `managedMessagesPerMonth` per channel (row 20.40; `null` = unlimited).
 *
 * Child-safety notices (`isChildSafetyNotice` in the domain: every safeguarding kind and the
 * incident reports) are never metered and never blocked by the allowance (owner rule): they don't
 * count toward `managedUsed` and go out even when the academy is over its limit.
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

export const overQuota = (used: number, limit: number | null) => limit !== null && used >= limit;

/** A stored notice's kind (rows keep plain strings; the domain reads them as its typed kinds). */
type NoticeKind = { category: string; kind: string };

/** Is a send of this notice free of the managed allowance? Null (a digest batch) is metered. */
export const unmetered = (n: NoticeKind | null): boolean =>
  n !== null && isChildSafetyNotice(n as Pick<NotificationIntent, "category" | "kind">);

/** The `category.kind` keys of the unmetered kinds, as one Postgres text[] literal. */
const UNMETERED_KEYS = `{${Object.keys(TEXT_POLICY)
  .filter((key) => {
    const [category, kind] = key.split(".");
    return unmetered({ category: category!, kind: kind! });
  })
  .join(",")}}`;

/**
 * Managed sends this calendar month (UTC) in the current tenant (inside `withTenant`), without the
 * child-safety notices (never metered).
 */
export async function managedUsed(em: EntityManager, channel: ManagedChannel): Promise<number> {
  const rows = await em.execute<{ used: string }[]>(
    `SELECT COALESCE(SUM(COALESCE(d.units, 1)), 0)::text AS used FROM deliveries d
       JOIN notifications n ON n.id = d.notification_id AND n.tenant_id = d.tenant_id
      WHERE d.channel = ? AND d.account_model = 'managed' AND d.status IN ('sent', 'delivered')
        AND d.created_at >= date_trunc('month', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc'
        AND d.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND NOT (n.category || '.' || n.kind = ANY(?::text[]))`,
    [channel, UNMETERED_KEYS],
  );
  return Number(rows[0]?.used ?? 0);
}

/**
 * Does the monthly allowance stop this managed send (inside `withTenant`)? A child-safety notice
 * is never stopped; anything else is once the month's metered sends reach the plan's limit.
 */
export async function managedQuotaReached(
  em: EntityManager,
  tenantId: string,
  channel: ManagedChannel,
  n: NoticeKind | null,
): Promise<boolean> {
  if (unmetered(n)) return false;
  return overQuota(await managedUsed(em, channel), await managedLimit(tenantId));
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
