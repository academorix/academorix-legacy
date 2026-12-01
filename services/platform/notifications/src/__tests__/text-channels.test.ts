import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { notificationIntent, type NotificationIntent } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { notifications, people, settings, tenancy } from "~encore/clients";

import { authAs, idem } from "#lib/testing";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../academorix/academy/people/src/__tests__/testing";
import { deliverIntent } from "../modules/notifications/services/core.service";
import { getOrm } from "../database/orm";
import { setProviderFetchForTests } from "../modules/providers/services/sms.service";
import { managedLimit } from "../modules/notifications/services/quota.service";
import { setWhatsAppForTests } from "../modules/whatsapp/services/whatsapp-send.service";

/*
 * FOLLOWUP-G (SMS / WhatsApp per kind, kind-only words, quota), FOLLOWUP-B (the academy's "Urgent
 * account notices ignore quiet hours") and NS11 (family invites by text) through the real
 * pipeline. WhatsApp goes to a fake fetch; no network, no secret.
 */

const WA = { accessToken: "wa-test-token", appSecret: "wa-test-app-secret", phoneNumberId: "1077" };

interface Call {
  url: string;
  body: string;
}
let calls: Call[] = [];
let waId = 0;
function fakeMeta() {
  calls = [];
  setWhatsAppForTests(WA);
  setProviderFetchForTests(async (url, init) => {
    calls.push({ url, body: String(init.body ?? "") });
    return new Response(JSON.stringify({ messages: [{ id: `wamid.txt${++waId}` }] }), {
      status: 200,
    });
  });
}
afterEach(() => {
  setProviderFetchForTests(null);
  setWhatsAppForTests(undefined);
});
const metaCalls = () => calls.filter((c) => c.url.includes("graph.facebook.com"));

let W: TestWorld;
let guardian: string;
let childFirst = "";
let childLast = "";

const putTenant = (key: string, value: unknown) =>
  settings.putValue({ idempotencyKey: idem(), scope: "tenant", key, value }, { authData: W.owner });

/** A member's own notification preference, written as the preferences endpoint would. */
async function setPreference(userId: string, pref: Record<string, unknown>) {
  await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute(
      `INSERT INTO preferences (tenant_id, user_id, preference, updated_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, now())
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET preference = EXCLUDED.preference, updated_at = now()`,
      [fromPublicId("user", userId), JSON.stringify(pref)],
    ),
  );
}
const ALL_DAY_QUIET = { enabled: true, start: "00:00", end: "23:59" };
const NO_QUIET = { enabled: false, start: "22:00", end: "07:00" };

async function deliveriesOf(userId: string, key: string) {
  const [category, kind] = key.split(".");
  return withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute<{ channel: string; mode: string; status: string; last_error: string | null }[]>(
      `SELECT d.channel, d.mode, d.status, d.last_error FROM deliveries d
         JOIN notifications n ON n.id = d.notification_id AND n.tenant_id = d.tenant_id
        WHERE d.recipient_user_id = ? AND n.category = ? AND n.kind = ?
        ORDER BY d.created_at`,
      [fromPublicId("user", userId), category, kind],
    ),
  );
}

const intent = (key: string, over: Partial<NotificationIntent> = {}): NotificationIntent => {
  const [category, kind] = key.split(".");
  return {
    category,
    kind,
    dedupeKey: `${key}:${idem()}`,
    recipientUserId: guardian,
    athleteId: null,
    title: `${childFirst} ${childLast}: something changed`,
    body: `${childFirst} has news.`,
    createdAt: new Date().toISOString(),
    data: {},
    ...over,
  } as unknown as NotificationIntent;
};

beforeAll(async () => {
  W = await buildTestWorld("txt");
  const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  guardian = r.guardians[0]!.userId;
  childFirst = r.athlete.firstName;
  childLast = r.athlete.lastName;
  await W.claim(guardian);
});

afterAll(async () => {
  await putTenant("notifications.urgentAccountIgnoresQuietHours", true);
  await putTenant("notifications.familyInvites.whatsapp", false);
});

describe("SMS / WhatsApp policy in the pipeline (FOLLOWUP-G)", () => {
  it("a WhatsApp notice carries kind-only words: never the child's name or the notice's text", async () => {
    fakeMeta();
    await setPreference(guardian, {
      quietHours: NO_QUIET,
      matrix: { schedule: { whatsapp: true }, staff: { whatsapp: true, sms: true } },
    });
    await deliverIntent(W.tenantId, intent("schedule.session_changed"));
    const rows = await deliveriesOf(guardian, "schedule.session_changed");
    expect(rows.find((d) => d.channel === "whatsapp")).toMatchObject({ status: "sent" });
    const sent = metaCalls();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).not.toContain(childFirst);
    expect(sent[0]!.body).not.toContain(childLast);
    expect(sent[0]!.body).not.toContain("has news");
    expect(sent[0]!.body).not.toContain("something changed");
  });

  it("a kind the policy keeps off text never gets a WhatsApp or SMS row, whatever the cells say", async () => {
    fakeMeta();
    await deliverIntent(
      W.tenantId,
      notificationIntent("staff", "approval_requested", {
        dedupeKey: `appr:${idem()}`,
        recipientUserId: guardian,
        title: "Approval needed",
        body: "A request is waiting for your decision.",
        createdAt: new Date().toISOString(),
        data: { approvalId: "apr_1", kind: "leave" },
      }),
    );
    const rows = await deliveriesOf(guardian, "staff.approval_requested");
    expect(rows.map((d) => d.channel)).not.toContain("whatsapp");
    expect(rows.map((d) => d.channel)).not.toContain("sms");
    expect(metaCalls()).toHaveLength(0);
  });

  it("an urgent kind never goes by WhatsApp", async () => {
    fakeMeta();
    await setPreference(guardian, {
      quietHours: NO_QUIET,
      matrix: { safeguarding: { whatsapp: true } },
    });
    await deliverIntent(
      W.tenantId,
      notificationIntent("safeguarding", "emergency_alert", {
        dedupeKey: `ea:${idem()}`,
        recipientUserId: guardian,
        title: "Lightning",
        body: "Everyone inside",
        createdAt: new Date().toISOString(),
        data: { broadcastId: "brd_1", requiresAck: true },
      }),
    );
    expect(
      (await deliveriesOf(guardian, "safeguarding.emergency_alert")).map((d) => d.channel),
    ).not.toContain("whatsapp");
    expect(metaCalls()).toHaveLength(0);
  });
});

describe("Urgent account notices ignore quiet hours (FOLLOWUP-B)", () => {
  const failed = () =>
    notificationIntent("payments", "payment_failed", {
      dedupeKey: `pf:${idem()}`,
      recipientUserId: guardian,
      title: "Payment failed",
      body: "The card was declined",
      createdAt: new Date().toISOString(),
      data: { invoiceId: newPublicId("invoice"), amountMinor: 1000, currency: "AED" },
    });
  const alert = () =>
    notificationIntent("safeguarding", "pickup_blocked", {
      dedupeKey: `pb:${idem()}`,
      recipientUserId: guardian,
      title: "Pickup blocked",
      body: "Someone tried to collect",
      createdAt: new Date().toISOString(),
      data: { athleteId: "ath_x", pickupEventId: "pke_1", at: new Date().toISOString() },
    });
  const emailOf = async (key: string) =>
    (await deliveriesOf(guardian, key)).filter((d) => d.channel === "email").at(-1);

  beforeAll(async () => {
    await setPreference(guardian, { quietHours: ALL_DAY_QUIET });
  });

  it("on (the default): a failed payment is sent inside quiet hours", async () => {
    await deliverIntent(W.tenantId, failed());
    expect(await emailOf("payments.payment_failed")).toMatchObject({ mode: "instant" });
  });

  it("off: a failed payment waits for quiet hours to end (deferred, not dropped)", async () => {
    await putTenant("notifications.urgentAccountIgnoresQuietHours", false);
    await deliverIntent(W.tenantId, failed());
    expect(await emailOf("payments.payment_failed")).toMatchObject({
      mode: "deferred",
      status: "queued",
    });
  });

  it("off changes nothing for a safeguarding alert: it goes at once", async () => {
    await deliverIntent(W.tenantId, alert());
    expect(await emailOf("safeguarding.pickup_blocked")).toMatchObject({ mode: "instant" });
    await putTenant("notifications.urgentAccountIgnoresQuietHours", true);
  });
});

describe("family invites by text (NS11)", () => {
  const JOIN = () => `http://localhost:3000/join/${W.tenantId}.${idem()}`;
  const system = () => ({ authData: authAs({ tenantID: W.tenantId, name: "Family invites" }) });
  const inviteText = (inviteId = newPublicId("familyInvite")) =>
    notifications.familyInviteText(
      {
        inviteId,
        guardianUserId: guardian,
        joinUrl: JOIN(),
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      },
      system(),
    );

  it("off by default: the academy hasn't turned it on, nothing is queued", async () => {
    fakeMeta();
    expect(await inviteText()).toMatchObject({ channel: null, reason: "off" });
    expect(metaCalls()).toHaveLength(0);
  });

  it("on but WhatsApp not set up here: still nothing (channelAvailable)", async () => {
    await putTenant("notifications.familyInvites.whatsapp", true);
    setWhatsAppForTests(null);
    expect(await inviteText()).toMatchObject({ channel: null, reason: "off" });
  });

  it("on and set up: one WhatsApp with a short link, no child's name, no raw token", async () => {
    fakeMeta();
    await setPreference(guardian, { quietHours: NO_QUIET });
    const r = await inviteText();
    expect(r).toMatchObject({ channel: "whatsapp", duplicate: false });
    const sent = metaCalls();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatch(/https?:\/\/[^"\s]+\/[A-Za-z0-9]{20,}/);
    expect(sent[0]!.body).not.toContain("/join/");
    expect(sent[0]!.body).not.toContain(childFirst);
    // Never in the inbox: the invitee opens the link, not the app.
    expect(
      (await deliveriesOf(guardian, "announcements.family_invite")).map((d) => d.channel),
    ).not.toContain("in_app");
  });

  it("follows the guardian's quiet hours: deferred, not sent", async () => {
    fakeMeta();
    await setPreference(guardian, { quietHours: ALL_DAY_QUIET });
    expect(await inviteText()).toMatchObject({ channel: "whatsapp" });
    expect(metaCalls()).toHaveLength(0);
    expect((await deliveriesOf(guardian, "announcements.family_invite")).at(-1)).toMatchObject({
      channel: "whatsapp",
      mode: "deferred",
      status: "queued",
    });
    await setPreference(guardian, { quietHours: NO_QUIET });
  });

  it("refuses anything but the site's own join page", async () => {
    const codeOf = (joinUrl: string) =>
      notifications
        .familyInviteText(
          {
            inviteId: newPublicId("familyInvite"),
            guardianUserId: guardian,
            joinUrl,
            expiresAt: new Date().toISOString(),
          },
          system(),
        )
        .then(() => "ok")
        .catch((e: { code?: string }) => e.code);
    expect(await codeOf("javascript:alert(1)")).toBe("invalid_argument");
    expect(await codeOf("https://evil.example/join/x")).toBe("invalid_argument");
    expect(await codeOf("http://localhost:3000/pay/x")).toBe("invalid_argument");
  });

  it("people's invite sends the text where the academy turned it on", async () => {
    fakeMeta();
    const r = await people.createAthlete(draft(W.teams.u10.id) as never, {
      authData: W.frontDesk,
    });
    const g = r.guardians[0]!.userId;
    const rows = await deliveriesOf(g, "announcements.family_invite");
    expect(rows.map((d) => d.channel)).toEqual(["whatsapp"]);
    expect(metaCalls().length + rows.filter((d) => d.mode === "deferred").length).toBe(1);
    for (const c of metaCalls()) expect(c.body).not.toContain(r.athlete.firstName);
  });

  it("held until live: a setup-mode academy's invite sends no text until Mark live", async () => {
    const H = await buildTestWorld("txh", { setupMode: true });
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "notifications.familyInvites.whatsapp",
        value: true,
      },
      { authData: H.owner },
    );
    fakeMeta();
    const r = await people.createAthlete(draft(H.teams.u10.id) as never, {
      authData: H.frontDesk,
    });
    const g = r.guardians[0]!.userId;
    const count = async () =>
      (
        await withTenant(await getOrm(), { tenantID: H.tenantId }, (em) =>
          em.execute<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM notifications WHERE kind = 'family_invite' AND recipient_user_id = ?`,
            [fromPublicId("user", g)],
          ),
        )
      )[0]!.n;
    expect(await count()).toBe(0);
    await tenancy.opsMarkLive({ id: H.tenantId });
    expect(await count()).toBe(1);
  });
});

describe("managed-send quota (FOLLOWUP-G)", () => {
  it("a WhatsApp send over the plan's monthly allowance is skipped, not sent", async () => {
    const limit = await managedLimit(W.tenantId);
    expect(limit).not.toBeNull();
    fakeMeta();
    const nid = newPublicId("notification");
    const did = newPublicId("delivery");
    const orm = await getOrm();
    await withTenant(orm, { tenantID: W.tenantId }, async (em) => {
      await em.execute(
        `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
         VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 'schedule', 'session_changed', 'x', 'x', '{}'::jsonb, '[]'::jsonb, false, false, ?, now())`,
        [fromPublicId("notification", nid), fromPublicId("user", guardian), `quota:${nid}`],
      );
      await em.execute(
        `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, account_model, units, send_at, created_at, updated_at)
         VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, 'whatsapp', 'instant', 'sent', '[]'::jsonb, 'managed', ?, now(), now(), now())`,
        [
          fromPublicId("delivery", did),
          fromPublicId("notification", nid),
          fromPublicId("user", guardian),
          limit,
        ],
      );
    });
    try {
      await setPreference(guardian, {
        quietHours: NO_QUIET,
        matrix: { schedule: { whatsapp: true } },
      });
      await deliverIntent(W.tenantId, intent("schedule.session_cancelled"));
      expect(metaCalls()).toHaveLength(0);
      expect(
        (await deliveriesOf(guardian, "schedule.session_cancelled")).find(
          (d) => d.channel === "whatsapp",
        ),
      ).toMatchObject({ status: "skipped", last_error: "monthly managed whatsapp limit reached" });
    } finally {
      await withTenant(orm, { tenantID: W.tenantId }, (em) =>
        em.execute(`DELETE FROM deliveries WHERE id = ?`, [fromPublicId("delivery", did)]),
      );
    }
  });
});
