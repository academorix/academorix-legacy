import { CONVERSION_WINDOW_DAYS } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import { invoiceChanged, type InvoiceChangedV1 } from "../../money/commerce/events";
import { athleteRegistered, type AthleteRegisteredV1 } from "../../academy/people/events";
import { getOrm } from "./orm";
import { tid } from "./tenant-sql";

/*
 * Campaign conversions (S.30). A signup (people's `athlete-registered`: the athlete's
 * guardians) or a payment (commerce's `invoice-changed` kind `paid`: the payer) by someone a
 * campaign reached in the last CONVERSION_WINDOW_DAYS is attributed to the latest send that
 * reached them before the event (last touch). One row per source event — UNIQUE (tenant,
 * kind, source) — so at-least-once redelivery never counts twice. Results read the rows
 * (`resultsFor`). Ids and amounts only: no names, no message content.
 */

export interface ConversionInput {
  kind: "signup" | "payment";
  /** ath_… for a signup, inv_… for a payment. */
  sourceId: string;
  userIds: readonly string[];
  occurredAt: string;
  amount?: { amountMinor: number; currency: string } | null;
}

/** Attribute one event (inside `withTenant`). Returns whether a conversion row was written. */
export async function attributeConversion(em: EntityManager, c: ConversionInput): Promise<boolean> {
  const users = c.userIds.filter((u) => u.startsWith("usr_")).map((u) => fromPublicId("user", u));
  if (users.length === 0) return false;
  const t = tid(em);
  const [send] = await em.execute<
    { id: string; campaign_id: string; channel: string; user_id: string }[]
  >(
    `SELECT id::text, campaign_id::text, channel, user_id::text FROM sends
      WHERE tenant_id = ?::uuid AND user_id = ANY(?::uuid[])
        AND status IN ('sent', 'delivered') AND sent_at IS NOT NULL
        AND sent_at <= ?::timestamptz
        AND sent_at > ?::timestamptz - make_interval(days => ?)
      ORDER BY sent_at DESC, id DESC
      LIMIT 1`,
    [t, `{${users.join(",")}}`, c.occurredAt, c.occurredAt, CONVERSION_WINDOW_DAYS],
  );
  if (!send) return false;
  const rows = await em.execute<{ id: string }[]>(
    `INSERT INTO campaign_conversions
       (id, tenant_id, campaign_id, send_id, channel, user_id, kind, source_id,
        amount_minor, currency, occurred_at, created_at)
     VALUES (?, ?::uuid, ?::uuid, ?::uuid, ?, ?::uuid, ?, ?, ?, ?, ?::timestamptz, now())
     ON CONFLICT (tenant_id, kind, source_id) DO NOTHING
     RETURNING id::text`,
    [
      fromPublicId("marketingConversion", newPublicId("marketingConversion")),
      t,
      send.campaign_id,
      send.id,
      send.channel,
      send.user_id,
      c.kind,
      c.sourceId,
      c.amount?.amountMinor ?? null,
      c.amount?.currency ?? null,
      c.occurredAt,
    ],
  );
  return rows.length > 0;
}

export async function recordConversion(tenantId: string, c: ConversionInput): Promise<boolean> {
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) => attributeConversion(em, c));
}

export async function onAthleteRegistered(msg: AthleteRegisteredV1): Promise<void> {
  await recordConversion(msg.tenantId, {
    kind: "signup",
    sourceId: msg.athleteId,
    userIds: msg.guardians.map((g) => g.userId),
    occurredAt: msg.occurredAt,
  });
}

export const _signups = new Subscription(athleteRegistered, "marketing-conversion-signup", {
  handler: onAthleteRegistered,
});

export async function onInvoiceChanged(msg: InvoiceChangedV1): Promise<void> {
  if (msg.kind !== "paid") return;
  await recordConversion(msg.tenantId, {
    kind: "payment",
    sourceId: msg.invoiceId,
    userIds: [msg.payerUserId],
    occurredAt: msg.occurredAt,
    amount: msg.total,
  });
}

export const _payments = new Subscription(invoiceChanged, "marketing-conversion-payment", {
  handler: onInvoiceChanged,
});
