import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { onDeliveryUpdated, onInboundKeyword } from "./api-consent";
import { resultsFor } from "./campaigns";
import { onAthleteRegistered, onInvoiceChanged } from "./conversions";
import { getOrm } from "./orm";

/*
 * marketing ← notifications (delivery results, inbound opt-out keywords), people (signups) and
 * commerce (paid invoices). Handlers are called directly: `encore test` doesn't deliver Pub/Sub.
 * Everything runs against the real database with fresh ids (RLS keeps tenants apart).
 */

const DAY = 86_400_000;

const world = () => {
  const tenantId = newPublicId("tenant");
  return {
    tenantId,
    inTenant: async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
      withTenant(await getOrm(), { tenantID: tenantId }, fn),
  };
};
type World = ReturnType<typeof world>;

async function seedSend(
  w: World,
  o: {
    userId: string;
    channel?: string;
    status?: string;
    campaignId?: string;
    sentAt?: Date | null;
  },
): Promise<string> {
  const sendId = newPublicId("marketingSend");
  const sentAt = o.sentAt === undefined ? new Date(Date.now() - DAY) : o.sentAt;
  await w.inTenant((em) =>
    em.execute(
      `INSERT INTO sends (id, tenant_id, campaign_id, occurrence, user_id, channel, status,
                          scheduled_at, sent_at, created_at, updated_at)
       VALUES (?, ?::uuid, ?::uuid, 'once', ?::uuid, ?, ?, now(), ?, now(), now())`,
      [
        fromPublicId("marketingSend", sendId),
        fromPublicId("tenant", w.tenantId),
        fromPublicId("campaign", o.campaignId ?? newPublicId("campaign")),
        fromPublicId("user", o.userId),
        o.channel ?? "email",
        o.status ?? "queued",
        sentAt,
      ],
    ),
  );
  return sendId;
}

const sendRow = (w: World, sendId: string) =>
  w.inTenant(async (em) => {
    const rows = await em.execute<
      {
        status: string;
        reason: string | null;
        provider: string | null;
        account_model: string | null;
        units: number | null;
        sent_at: Date | null;
        delivered_at: Date | null;
        opened_at: Date | null;
        clicked_at: Date | null;
        unsubscribed_at: Date | null;
      }[]
    >(
      `SELECT status, reason, provider, account_model, units, sent_at, delivered_at, opened_at,
              clicked_at, unsubscribed_at FROM sends WHERE id = ?`,
      [fromPublicId("marketingSend", sendId)],
    );
    return rows[0] ?? null;
  });

const delivery = (w: World, sendId: string, userId: string, over: Record<string, unknown>) => ({
  version: 1 as const,
  tenantId: w.tenantId,
  deliveryId: newPublicId("delivery"),
  sendId,
  campaignId: null,
  recipientUserId: userId,
  channel: "email",
  status: "sent" as const,
  error: null,
  provider: null,
  accountModel: null,
  units: null,
  occurredAt: new Date().toISOString(),
  ...over,
});

describe("marketing ← notifications.delivery-updated", () => {
  it("moves a send forward only: delivered is never overwritten by a late sent; failures carry a short reason", async () => {
    const w = world();
    const userId = newPublicId("user");
    const sendId = await seedSend(w, { userId, channel: "sms" });

    await onDeliveryUpdated(
      delivery(w, sendId, userId, {
        channel: "sms",
        status: "sent",
        provider: "unifonic",
        accountModel: "managed",
        units: 2,
      }),
    );
    expect(await sendRow(w, sendId)).toMatchObject({
      status: "sent",
      provider: "unifonic",
      account_model: "managed",
      units: 2,
    });
    expect((await sendRow(w, sendId))?.sent_at).not.toBeNull();

    await onDeliveryUpdated(delivery(w, sendId, userId, { channel: "sms", status: "delivered" }));
    expect(await sendRow(w, sendId)).toMatchObject({ status: "delivered" });
    expect((await sendRow(w, sendId))?.delivered_at).not.toBeNull();

    // A late "sent" (out of order / redelivered) never overwrites "delivered".
    await onDeliveryUpdated(delivery(w, sendId, userId, { channel: "sms", status: "sent" }));
    expect((await sendRow(w, sendId))?.status).toBe("delivered");

    // A failure on a fresh send records the provider's reason, cut to 80 characters.
    const failed = await seedSend(w, { userId, channel: "email" });
    await onDeliveryUpdated(
      delivery(w, failed, userId, { status: "bounced", error: "x".repeat(200) }),
    );
    const row = await sendRow(w, failed);
    expect(row).toMatchObject({ status: "bounced" });
    expect(row?.reason).toHaveLength(80);
  });

  it("opens and clicks are timestamps that keep the first value and leave the status alone", async () => {
    const w = world();
    const userId = newPublicId("user");
    const sendId = await seedSend(w, { userId });
    await onDeliveryUpdated(delivery(w, sendId, userId, { status: "delivered" }));
    await onDeliveryUpdated(
      delivery(w, sendId, userId, { status: "opened", occurredAt: "2026-10-01T10:00:00Z" }),
    );
    await onDeliveryUpdated(
      delivery(w, sendId, userId, { status: "opened", occurredAt: "2026-10-02T10:00:00Z" }),
    );
    await onDeliveryUpdated(
      delivery(w, sendId, userId, { status: "clicked", occurredAt: "2026-10-03T10:00:00Z" }),
    );
    const row = await sendRow(w, sendId);
    expect(row?.status).toBe("delivered");
    expect(row?.opened_at?.toISOString()).toBe("2026-10-01T10:00:00.000Z");
    expect(row?.clicked_at?.toISOString()).toBe("2026-10-03T10:00:00.000Z");
  });

  it("ignores deliveries that aren't a marketing send, an unknown send, and another academy's send", async () => {
    const w = world();
    const other = world();
    const userId = newPublicId("user");
    const sendId = await seedSend(w, { userId });
    // a transactional notification (no msd_ id) and an unknown msd_ id: no-ops
    await expect(
      onDeliveryUpdated(delivery(w, "ntf_something", userId, { status: "delivered" })),
    ).resolves.toBeUndefined();
    await expect(
      onDeliveryUpdated(delivery(w, newPublicId("marketingSend"), userId, { status: "delivered" })),
    ).resolves.toBeUndefined();
    // the same send id reported under another tenant never touches this tenant's row
    await onDeliveryUpdated(delivery(other, sendId, userId, { status: "delivered" }));
    expect((await sendRow(w, sendId))?.status).toBe("queued");
  });
});

describe("marketing ← notifications.inbound-keyword", () => {
  const consentRows = (w: World, userId: string) =>
    w.inTenant((em) =>
      em.execute<{ channel: string; value: string; source: string; evidence: string | null }[]>(
        `SELECT channel, value, source, evidence FROM consent_records
          WHERE user_id = ? ORDER BY at, id`,
        [fromPublicId("user", userId)],
      ),
    );

  it("STOP appends an SMS opt-out (keyword) and marks the latest send unsubscribed; redelivery stays in the ledger as evidence", async () => {
    const w = world();
    const userId = newPublicId("user");
    const older = await seedSend(w, {
      userId,
      channel: "sms",
      status: "delivered",
      sentAt: new Date(Date.now() - 3 * DAY),
    });
    const latest = await seedSend(w, {
      userId,
      channel: "sms",
      status: "delivered",
      sentAt: new Date(Date.now() - DAY),
    });
    await onInboundKeyword({
      version: 1,
      dedupeKey: "unifonic:msg-1",
      tenantId: w.tenantId,
      recipientUserId: userId,
      channel: "sms",
      keyword: "STOP",
      occurredAt: new Date().toISOString(),
    });
    expect(await consentRows(w, userId)).toEqual([
      { channel: "sms", value: "opt_out", source: "keyword", evidence: "STOP" },
    ]);
    expect((await sendRow(w, latest))?.unsubscribed_at).not.toBeNull();
    expect((await sendRow(w, older))?.unsubscribed_at).toBeNull();
  });

  it("a spam complaint opts the person out of email only, evidence cut to 20 characters", async () => {
    const w = world();
    const userId = newPublicId("user");
    await onInboundKeyword({
      version: 1,
      dedupeKey: "resend:evt-1",
      tenantId: w.tenantId,
      recipientUserId: userId,
      channel: "email",
      keyword: "complaint-".repeat(5),
      occurredAt: new Date().toISOString(),
    });
    const rows = await consentRows(w, userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channel: "email", value: "opt_out", source: "keyword" });
    expect(rows[0]!.evidence).toHaveLength(20);
  });
});

describe("marketing ← people.athlete-registered / commerce.invoice-changed (conversions)", () => {
  const conversions = (w: World, campaignId: string) =>
    w.inTenant(async (em) => (await resultsFor(em, [campaignId])).get(campaignId)!);

  it("a signup converts the guardian who got a send; a payment only when the invoice was paid", async () => {
    const w = world();
    const campaignId = newPublicId("campaign");
    const guardian = newPublicId("user");
    await seedSend(w, {
      userId: guardian,
      campaignId,
      channel: "email",
      status: "delivered",
      sentAt: new Date(Date.now() - 2 * DAY),
    });
    const registered = {
      version: 1 as const,
      dedupeKey: "reg-1",
      tenantId: w.tenantId,
      scopeId: newPublicId("scope"),
      scopePath: "acad.north",
      athleteId: newPublicId("athlete"),
      athlete: { firstName: "Hamad", lastName: "K", dateOfBirth: "2016-01-01" },
      guardians: [{ userId: guardian, isPrimary: true }],
      enrollment: null,
      membership: null,
      source: "registration" as const,
      sourceId: null,
      actorUserId: null,
      occurredAt: new Date().toISOString(),
    };
    await onAthleteRegistered(registered);
    await onAthleteRegistered(registered); // redelivery: counted once
    expect((await conversions(w, campaignId)).conversions).toBe(1);

    const invoice = (kind: "issued" | "paid", invoiceId: string) => ({
      version: 1 as const,
      dedupeKey: `${invoiceId}:${kind}`,
      tenantId: w.tenantId,
      kind,
      invoiceId,
      number: "INV-1",
      payerUserId: guardian,
      athleteId: null,
      scopePath: "acad.north",
      total: { amountMinor: 45_000, currency: "AED" },
      amountDue: { amountMinor: kind === "paid" ? 0 : 45_000, currency: "AED" },
      dueOn: "2026-10-30",
      dayOffset: 0,
      occurredAt: new Date().toISOString(),
    });
    const inv = newPublicId("invoice");
    await onInvoiceChanged(invoice("issued", inv)); // not a payment yet
    expect((await conversions(w, campaignId)).conversions).toBe(1);
    await onInvoiceChanged(invoice("paid", inv));
    await onInvoiceChanged(invoice("paid", inv));
    expect((await conversions(w, campaignId)).conversions).toBe(2);
  });

  it("a guardian who never received a send is not a conversion", async () => {
    const w = world();
    const campaignId = newPublicId("campaign");
    await seedSend(w, { userId: newPublicId("user"), campaignId, status: "delivered" });
    await onAthleteRegistered({
      version: 1,
      dedupeKey: "reg-2",
      tenantId: w.tenantId,
      scopeId: newPublicId("scope"),
      scopePath: "acad.north",
      athleteId: newPublicId("athlete"),
      athlete: { firstName: "A", lastName: "B", dateOfBirth: "2016-01-01" },
      guardians: [{ userId: newPublicId("user"), isPrimary: true }],
      enrollment: null,
      membership: null,
      source: "create",
      sourceId: null,
      actorUserId: null,
      occurredAt: new Date().toISOString(),
    });
    expect((await conversions(w, campaignId)).conversions).toBe(0);
  });
});
