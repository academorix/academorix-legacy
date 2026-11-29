import {
  isBillingExemptNotice,
  managedMessageAllowance,
  TEXT_POLICY,
  type NotificationIntent,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { tenancy } from "~encore/clients";

import { authAs } from "../../../../../../lib/synthetic-auth";

/*
 * Backlog 13.7 — monthly limits on the managed senders (Academorix's own SMS / WhatsApp accounts).
 * BYO accounts are the academy's own bill and are never limited. Usage is counted from the delivery
 * log (units for SMS, one per WhatsApp message), so there is no counter to drift. The limit is the
 * academy plan's `managedMessagesPerMonth` per channel (row 20.40; `null` = unlimited).
 *
 * The owner's never-metered list (`isBillingExemptNotice` in the domain: every safeguarding kind,
 * the incident reports, the family's attendance / check-in notices and the three account security
 * notices) is never counted toward `managedUsed` and never blocked: those texts go out even when
 * the academy is over its limit. "Never blocked" and "never metered" are one rule on purpose: a
 * notice that is sent over the limit but still counted would push the academy's ordinary texts
 * out instead.
 * Their SMS / WhatsApp words are always Academorix's fixed wording (`fixedTextWording`), so no
 * academy copy can ride on them free of the allowance. WhatsApp never carries the child-safety
 * kinds today (`TEXT_POLICY`), so for them its check is a backstop; the opted-in attendance /
 * check-in notices can go by WhatsApp and are exempt there too.
 */
export type ManagedChannel = "sms" | "whatsapp";

export interface ManagedUsage {
  channel: ManagedChannel;
  /** Managed sends this month that count toward the allowance. */
  used: number;
  /**
   * Managed sends this month on the never-metered list (safety, check-in, account security): sent
   * and billed by the provider, but not counted toward the allowance. `used + notCounted` matches
   * the provider bill.
   */
  notCounted: number;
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
  n !== null && isBillingExemptNotice(n as Pick<NotificationIntent, "category" | "kind">);

/**
 * The `category.kind` keys `unmetered` frees, over every typed kind: the SQL below reads this list,
 * so the count and the gate come from the same function. The SQL also frees the whole
 * safeguarding category, a net for a kind written by an untyped producer.
 */
export const UNMETERED_KEYS: readonly string[] = Object.keys(TEXT_POLICY).filter((key) => {
  const [category = "", kind = ""] = key.split(".");
  return unmetered({ category, kind });
});
const UNMETERED_PG = `{${UNMETERED_KEYS.join(",")}}`;

/**
 * SMS / WhatsApp words of a never-metered notice are Academorix's fixed wording: an academy's
 * override is refused on save (copy-api.ts) and ignored when sending (core.ts `textNoticeBody`).
 * Email, push and in-app copy stay editable.
 */
export function fixedTextWording(key: string, channel: string): boolean {
  if (channel !== "sms" && channel !== "whatsapp") return false;
  const [category = "", kind = ""] = key.split(".");
  return unmetered({ category, kind });
}

/** This month's (UTC) managed sends in the current tenant (inside `withTenant`), split by metering. */
async function managedCounts(
  em: EntityManager,
  channel: ManagedChannel,
): Promise<{ used: number; notCounted: number }> {
  const rows = await em.execute<{ used: string; not_counted: string }[]>(
    `SELECT COALESCE(SUM(units) FILTER (WHERE NOT exempt), 0)::text AS used,
            COALESCE(SUM(units) FILTER (WHERE exempt), 0)::text AS not_counted
       FROM (SELECT COALESCE(d.units, 1) AS units,
                    (n.category = 'safeguarding' OR n.category || '.' || n.kind = ANY(?::text[])) AS exempt
               FROM deliveries d
               JOIN notifications n ON n.id = d.notification_id AND n.tenant_id = d.tenant_id
              WHERE d.channel = ? AND d.account_model = 'managed' AND d.status IN ('sent', 'delivered')
                AND d.created_at >= date_trunc('month', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc'
                AND d.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid) s`,
    [UNMETERED_PG, channel],
  );
  return { used: Number(rows[0]?.used ?? 0), notCounted: Number(rows[0]?.not_counted ?? 0) };
}

/**
 * Managed sends this calendar month (UTC) in the current tenant (inside `withTenant`) that count
 * toward the allowance: never the never-metered list.
 */
export async function managedUsed(em: EntityManager, channel: ManagedChannel): Promise<number> {
  return (await managedCounts(em, channel)).used;
}

/**
 * Does the monthly allowance stop this managed send (inside `withTenant`)? A never-metered notice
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
      ...(await managedCounts(em, channel)),
      limit,
    })),
  );
}
