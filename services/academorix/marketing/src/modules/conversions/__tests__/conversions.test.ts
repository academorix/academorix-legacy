import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { CONVERSION_WINDOW_DAYS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { resultsFor } from "../../campaigns/services/campaigns.service";
import { recordConversion } from "../listeners/conversions.listener";
import { getOrm } from "../../../database/orm";

/*
 * S.30: a signup / payment within the window after a send is that campaign's conversion (last
 * touch), counted once per source event, per channel, and never across academies.
 */

const DAY = 86_400_000;

async function seedSend(
  tenantId: string,
  o: { campaignId: string; userId: string; channel: string; sentAt: Date; status?: string },
) {
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO sends (id, tenant_id, campaign_id, occurrence, user_id, channel, status,
                          scheduled_at, sent_at, created_at, updated_at)
       VALUES (?, ?::uuid, ?::uuid, 'once', ?::uuid, ?, ?, ?, ?, now(), now())`,
      [
        fromPublicId("marketingSend", newPublicId("marketingSend")),
        fromPublicId("tenant", tenantId),
        fromPublicId("campaign", o.campaignId),
        fromPublicId("user", o.userId),
        o.channel,
        o.status ?? "delivered",
        o.sentAt,
        o.sentAt,
      ],
    ),
  );
}

const results = async (tenantId: string, campaignId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) =>
    (await resultsFor(em, [campaignId])).get(campaignId)!,
  );

describe("campaign conversions", () => {
  it("attributes a signup and a payment to the latest send in the window, once", async () => {
    const tenant = newPublicId("tenant");
    const older = newPublicId("campaign");
    const latest = newPublicId("campaign");
    const guardian = newPublicId("user");
    const now = Date.now();
    await seedSend(tenant, {
      campaignId: older,
      userId: guardian,
      channel: "email",
      sentAt: new Date(now - 5 * DAY),
    });
    await seedSend(tenant, {
      campaignId: latest,
      userId: guardian,
      channel: "sms",
      sentAt: new Date(now - 2 * DAY),
    });

    const signup = {
      kind: "signup" as const,
      sourceId: newPublicId("athlete"),
      userIds: [guardian],
      occurredAt: new Date(now).toISOString(),
    };
    expect(await recordConversion(tenant, signup)).toBe(true);
    // Redelivery of the same event: no second count.
    expect(await recordConversion(tenant, signup)).toBe(false);
    expect(
      await recordConversion(tenant, {
        kind: "payment",
        sourceId: newPublicId("invoice"),
        userIds: [guardian],
        occurredAt: new Date(now).toISOString(),
        amount: { amountMinor: 45000, currency: "AED" },
      }),
    ).toBe(true);

    const r = await results(tenant, latest);
    expect(r.conversions).toBe(2);
    expect(r.byChannel.sms?.conversions).toBe(2);
    expect((await results(tenant, older)).conversions).toBe(0);
  });

  it("ignores events outside the window, before the send, or for a failed send", async () => {
    const tenant = newPublicId("tenant");
    const campaign = newPublicId("campaign");
    const a = newPublicId("user");
    const b = newPublicId("user");
    const now = Date.now();
    await seedSend(tenant, {
      campaignId: campaign,
      userId: a,
      channel: "email",
      sentAt: new Date(now - (CONVERSION_WINDOW_DAYS + 1) * DAY),
    });
    await seedSend(tenant, {
      campaignId: campaign,
      userId: b,
      channel: "email",
      sentAt: new Date(now - DAY),
      status: "failed",
    });
    const at = new Date(now).toISOString();
    expect(
      await recordConversion(tenant, {
        kind: "signup",
        sourceId: newPublicId("athlete"),
        userIds: [a],
        occurredAt: at,
      }),
    ).toBe(false);
    expect(
      await recordConversion(tenant, {
        kind: "signup",
        sourceId: newPublicId("athlete"),
        userIds: [b],
        occurredAt: at,
      }),
    ).toBe(false);
    // An event before the send never counts.
    const c = newPublicId("user");
    await seedSend(tenant, {
      campaignId: campaign,
      userId: c,
      channel: "email",
      sentAt: new Date(now),
    });
    expect(
      await recordConversion(tenant, {
        kind: "signup",
        sourceId: newPublicId("athlete"),
        userIds: [c],
        occurredAt: new Date(now - DAY).toISOString(),
      }),
    ).toBe(false);
    expect((await results(tenant, campaign)).conversions).toBe(0);
  });

  it("never attributes across academies, and RLS hides rows outside withTenant", async () => {
    const a = newPublicId("tenant");
    const b = newPublicId("tenant");
    const campaign = newPublicId("campaign");
    const user = newPublicId("user");
    await seedSend(a, {
      campaignId: campaign,
      userId: user,
      channel: "email",
      sentAt: new Date(Date.now() - DAY),
    });
    // The same person signs up in academy B: A's send isn't B's conversion.
    expect(
      await recordConversion(b, {
        kind: "signup",
        sourceId: newPublicId("athlete"),
        userIds: [user],
        occurredAt: new Date().toISOString(),
      }),
    ).toBe(false);
    expect(
      await recordConversion(a, {
        kind: "signup",
        sourceId: newPublicId("athlete"),
        userIds: [user],
        occurredAt: new Date().toISOString(),
      }),
    ).toBe(true);
    expect((await results(b, campaign)).conversions).toBe(0);
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM campaign_conversions WHERE campaign_id = ?::uuid`,
        [fromPublicId("campaign", campaign)],
      ),
    );
    expect(rows[0]!.n).toBe(0);
  });
});
