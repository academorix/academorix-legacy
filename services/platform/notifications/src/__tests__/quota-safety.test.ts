import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { notificationIntent, type NotificationIntent } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { notifications, people } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../academorix/academy/people/src/__tests__/testing";
import { deliverIntent, sendDigests } from "../modules/notifications/services/core.service";
import { getOrm } from "../database/orm";
import { setProviderFetchForTests } from "../modules/providers/services/sms.service";
import {
  managedLimit,
  managedQuotaReached,
  managedUsage,
  managedUsed,
} from "../modules/notifications/services/quota.service";
import { setManagedSmsForTests } from "../modules/notifications/services/sms-config.service";
import { setWhatsAppForTests } from "../modules/whatsapp/services/whatsapp-send.service";

/*
 * Owner rule: "registers, check-in, pickup, safeguarding, medical, incidents, emergency alerts and
 * their messages" are never metered and never blocked by a plan allowance (the domain's
 * `isBillingExemptNotice`). Over the managed monthly SMS / WhatsApp limit an ordinary notice is
 * still skipped ("monthly managed … limit reached"); an emergency alert, a pickup notice, a
 * safeguarding concern, a check-in notice or an account security notice is sent, none of them
 * counts toward the allowance, and their text is always Academorix's fixed wording (no academy
 * copy rides on them).
 * Every provider call goes to a fake fetch: no network, no real account.
 */

const MANAGED = {
  accountSid: "sentinel-managed-sms-sid-5e1c7a-never-printed",
  authToken: "sentinel-managed-sms-token-9b04d2-never-printed",
};
const WA = {
  accessToken: "sentinel-quota-wa-token-3f7a91-never-printed",
  appSecret: "sentinel-quota-wa-secret-c2d8e4-never-printed",
  phoneNumberId: "1099",
};

interface Call {
  url: string;
  method: string;
  body: string;
}
let calls: Call[] = [];
let ref = 0;
function fakeProviders() {
  calls = [];
  setManagedSmsForTests(MANAGED);
  setWhatsAppForTests(WA);
  setProviderFetchForTests(async (url, init) => {
    calls.push({ url, method: String(init.method ?? "GET"), body: String(init.body ?? "") });
    if (url.includes("graph.facebook.com"))
      return new Response(JSON.stringify({ messages: [{ id: `wamid.quota${++ref}` }] }), {
        status: 200,
      });
    return new Response(JSON.stringify({ sid: `SMq${++ref}`, num_segments: "1" }), {
      status: 201,
    });
  });
}
afterEach(() => {
  setProviderFetchForTests(null);
  setWhatsAppForTests(undefined);
  setManagedSmsForTests(undefined);
});
const smsCalls = () => calls.filter((c) => c.url.includes("api.twilio.com") && c.method === "POST");
const waCalls = () => calls.filter((c) => c.url.includes("graph.facebook.com"));
const smsBodies = () => smsCalls().map((c) => new URLSearchParams(c.body).get("Body") ?? "");

let W: TestWorld;
let guardian: string;
let limit: number;

const inTenant = async <T>(fn: (em: EntityManager) => Promise<T>): Promise<T> =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, fn);

/** A managed send already made this month (counts toward the allowance unless it is safety). */
async function seedUsage(channel: "sms" | "whatsapp", key: string, units: number) {
  const [category, kind] = key.split(".");
  const nid = newPublicId("notification");
  const did = newPublicId("delivery");
  await inTenant(async (em) => {
    await em.execute(
      `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
       VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, 'x', 'x', '{}'::jsonb, '[]'::jsonb, false, false, ?, now())`,
      [
        fromPublicId("notification", nid),
        fromPublicId("user", guardian),
        category,
        kind,
        `q:${nid}`,
      ],
    );
    await em.execute(
      `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, account_model, units, send_at, created_at, updated_at)
       VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, 'instant', 'sent', '[]'::jsonb, 'managed', ?, now(), now(), now())`,
      [
        fromPublicId("delivery", did),
        fromPublicId("notification", nid),
        fromPublicId("user", guardian),
        channel,
        units,
      ],
    );
  });
}

/** Every managed send so far (seeded and real) taken off the count, so each test starts at zero. */
async function clearUsage() {
  await inTenant((em) =>
    em.execute(
      `UPDATE deliveries SET account_model = NULL WHERE account_model = 'managed' AND recipient_user_id = ?`,
      [fromPublicId("user", guardian)],
    ),
  );
}

async function lastDelivery(key: string, channel: "sms" | "whatsapp") {
  const [category, kind] = key.split(".");
  const rows = await inTenant((em) =>
    em.execute<{ channel: string; status: string; last_error: string | null }[]>(
      `SELECT d.channel, d.status, d.last_error FROM deliveries d
         JOIN notifications n ON n.id = d.notification_id AND n.tenant_id = d.tenant_id
        WHERE d.recipient_user_id = ? AND n.category = ? AND n.kind = ? AND d.channel = ?
        ORDER BY d.created_at DESC LIMIT 1`,
      [fromPublicId("user", guardian), category, kind, channel],
    ),
  );
  return rows[0];
}

const ordinary = (kind: "session_changed" | "session_cancelled" = "session_changed") =>
  ({
    category: "schedule",
    kind,
    dedupeKey: `sc:${idem()}`,
    recipientUserId: guardian,
    athleteId: null,
    title: "Session moved",
    body: "Training moved to 6pm",
    createdAt: new Date().toISOString(),
    data: {},
  }) as unknown as NotificationIntent;

const at = () => new Date().toISOString();
const SAFETY: Record<string, () => NotificationIntent> = {
  "safeguarding.emergency_alert": () =>
    notificationIntent("safeguarding", "emergency_alert", {
      dedupeKey: `ea:${idem()}`,
      recipientUserId: guardian,
      title: "Lightning",
      body: "Everyone inside",
      createdAt: at(),
      data: { broadcastId: "brd_quota", requiresAck: true },
    }),
  "safeguarding.pickup_notice": () =>
    notificationIntent("safeguarding", "pickup_notice", {
      dedupeKey: `pn:${idem()}`,
      recipientUserId: guardian,
      title: "Collected",
      body: "Collected by an approved person",
      createdAt: at(),
      data: { athleteId: "ath_quota", pickupBy: "Approved person", at: at() },
    }),
  "safeguarding.concern_raised": () =>
    notificationIntent("safeguarding", "concern_raised", {
      dedupeKey: `cr:${idem()}`,
      recipientUserId: guardian,
      title: "Safeguarding concern",
      body: "Open the app",
      createdAt: at(),
      data: { caseId: "sgc_quota", severity: "high" },
    }),
  "staff.incident_reported_staff": () =>
    notificationIntent("staff", "incident_reported_staff", {
      dedupeKey: `ir:${idem()}`,
      recipientUserId: guardian,
      title: "Incident reported",
      body: "Open the app to read the report.",
      createdAt: at(),
      data: { incidentId: "inc_quota" },
    }),
};

beforeAll(async () => {
  W = await buildTestWorld("msq");
  guardian = (await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk }))
    .guardians[0]!.userId;
  await W.claim(guardian);
  const plan = await managedLimit(W.tenantId);
  if (!plan) throw new Error("the test academy's plan should have a managed message allowance");
  limit = plan;
  await inTenant(async (em) => {
    // The academy sends SMS through Academorix's managed account (verified).
    await em.execute(
      `INSERT INTO provider_configs (tenant_id, channel, provider, account_model, sender, status, verified_at, version, updated_by, updated_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'sms', 'twilio', 'managed', ?, 'verified', now(), 1, NULL, now())`,
      [`MG${"b".repeat(32)}`],
    );
    // No quiet hours; the guardian opted in to schedule texts. No push device: the safety kinds
    // go by SMS (their `fallback` rule), on by default in the safeguarding / staff cells.
    await em.execute(
      `INSERT INTO preferences (tenant_id, user_id, preference, updated_at)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, now())
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET preference = EXCLUDED.preference, updated_at = now()`,
      [
        fromPublicId("user", guardian),
        JSON.stringify({
          quietHours: { enabled: false, start: "22:00", end: "07:00" },
          matrix: {
            schedule: { sms: true, whatsapp: true },
            attendance: { sms: true, whatsapp: true },
          },
        }),
      ],
    );
  });
});

afterAll(async () => {
  await clearUsage();
});

describe("managed allowance and child-safety messages (SMS)", () => {
  it("under the limit nothing changes: an ordinary SMS and a safety SMS both go", async () => {
    await clearUsage();
    fakeProviders();
    await deliverIntent(W.tenantId, ordinary());
    await deliverIntent(W.tenantId, SAFETY["safeguarding.pickup_notice"]!());
    expect(await lastDelivery("schedule.session_changed", "sms")).toMatchObject({
      status: "sent",
    });
    expect(await lastDelivery("safeguarding.pickup_notice", "sms")).toMatchObject({
      status: "sent",
    });
    expect(smsCalls()).toHaveLength(2);
  });

  it("over the limit an ordinary SMS is skipped with the same error as before, no provider call", async () => {
    await clearUsage();
    await seedUsage("sms", "schedule.session_changed", limit);
    fakeProviders();
    await deliverIntent(W.tenantId, ordinary());
    expect(await lastDelivery("schedule.session_changed", "sms")).toMatchObject({
      status: "skipped",
      last_error: "monthly managed sms limit reached",
    });
    expect(smsCalls()).toHaveLength(0);
  });

  it("over the limit emergency, pickup, safeguarding and incident messages are still sent", async () => {
    await clearUsage();
    await seedUsage("sms", "schedule.session_changed", limit);
    fakeProviders();
    for (const [key, make] of Object.entries(SAFETY)) {
      await deliverIntent(W.tenantId, make());
      expect(await lastDelivery(key, "sms"), key).toMatchObject({
        status: "sent",
        last_error: null,
      });
    }
    expect(smsCalls()).toHaveLength(Object.keys(SAFETY).length);
  });

  it("safety messages are never metered: sending them leaves the month's usage where it was", async () => {
    await clearUsage();
    await seedUsage("sms", "schedule.session_changed", limit - 1);
    const before = await inTenant((em) => managedUsed(em, "sms"));
    expect(before).toBe(limit - 1);
    fakeProviders();
    await deliverIntent(W.tenantId, SAFETY["safeguarding.emergency_alert"]!());
    await deliverIntent(W.tenantId, SAFETY["safeguarding.pickup_notice"]!());
    expect(smsCalls()).toHaveLength(2);
    expect(await inTenant((em) => managedUsed(em, "sms"))).toBe(before);
    // ...so the academy's last metered SMS of the month still goes.
    await deliverIntent(W.tenantId, ordinary());
    expect(await lastDelivery("schedule.session_changed", "sms")).toMatchObject({
      status: "sent",
    });
  });

  it("a month of safety sends alone never puts the academy over its limit", async () => {
    await clearUsage();
    await seedUsage("sms", "safeguarding.emergency_alert", limit * 2);
    expect(await inTenant((em) => managedUsed(em, "sms"))).toBe(0);
    fakeProviders();
    await deliverIntent(W.tenantId, ordinary());
    expect(await lastDelivery("schedule.session_changed", "sms")).toMatchObject({
      status: "sent",
    });
  });
});

describe("managed allowance and child-safety messages (WhatsApp)", () => {
  const kind = (key: string) => {
    const [category, k] = key.split(".");
    return { category, kind: k } as Pick<NotificationIntent, "category" | "kind">;
  };
  const reached = (key: string | null) =>
    inTenant((em) => managedQuotaReached(em, W.tenantId, "whatsapp", key ? kind(key) : null));

  it("under the limit nothing changes: an ordinary WhatsApp goes and no kind is stopped", async () => {
    await clearUsage();
    fakeProviders();
    await deliverIntent(W.tenantId, ordinary("session_cancelled"));
    expect(await lastDelivery("schedule.session_cancelled", "whatsapp")).toMatchObject({
      status: "sent",
    });
    expect(waCalls()).toHaveLength(1);
    expect(await reached("schedule.session_cancelled")).toBe(false);
    expect(await reached("safeguarding.emergency_alert")).toBe(false);
  });

  it("over the limit an ordinary WhatsApp is skipped with the same error as before", async () => {
    await clearUsage();
    await seedUsage("whatsapp", "schedule.session_changed", limit);
    fakeProviders();
    await deliverIntent(W.tenantId, ordinary("session_cancelled"));
    expect(await lastDelivery("schedule.session_cancelled", "whatsapp")).toMatchObject({
      status: "skipped",
      last_error: "monthly managed whatsapp limit reached",
    });
    expect(waCalls()).toHaveLength(0);
  });

  it("over the limit the allowance never stops a safety kind; a digest or ordinary kind it does", async () => {
    await clearUsage();
    await seedUsage("whatsapp", "schedule.session_changed", limit);
    for (const key of Object.keys(SAFETY)) expect(await reached(key), key).toBe(false);
    expect(await reached("schedule.session_cancelled")).toBe(true);
    expect(await reached("marketing.promotion")).toBe(true);
    expect(await reached(null)).toBe(true);
  });

  it("safety WhatsApp sends don't count toward the allowance", async () => {
    await clearUsage();
    await seedUsage("whatsapp", "safeguarding.pickup_notice", limit * 2);
    expect(await inTenant((em) => managedUsed(em, "whatsapp"))).toBe(0);
    expect(await reached("schedule.session_cancelled")).toBe(false);
  });
});

const ATTENDANCE: Record<string, () => NotificationIntent> = {
  "attendance.session_update": () =>
    notificationIntent("attendance", "session_update", {
      dedupeKey: `su:${idem()}`,
      recipientUserId: guardian,
      title: "Arrived",
      body: "Arrived at training",
      createdAt: at(),
      data: { eventId: "evt_quota", athleteId: "ath_quota", stage: "arrived", at: at() },
    }),
  "attendance.checked_in": () =>
    notificationIntent("attendance", "checked_in", {
      dedupeKey: `ci:${idem()}`,
      recipientUserId: guardian,
      title: "Checked in",
      body: "Checked in",
      createdAt: at(),
      data: { eventId: "evt_quota", title: "Training", at: at() },
    }),
  "attendance.marked_absent": () =>
    notificationIntent("attendance", "marked_absent", {
      dedupeKey: `ma:${idem()}`,
      recipientUserId: guardian,
      title: "Absent",
      body: "Marked absent",
      createdAt: at(),
      data: { eventId: "evt_quota", title: "Training" },
    }),
  "attendance.marked_late": () =>
    notificationIntent("attendance", "marked_late", {
      dedupeKey: `ml:${idem()}`,
      recipientUserId: guardian,
      title: "Late",
      body: "Marked late",
      createdAt: at(),
      data: { eventId: "evt_quota", title: "Training" },
    }),
};

/*
 * Account security notices (owner: "security alerts are never blocked by the text-message
 * allowance"): `account.new_sign_in`, `password_changed`, `access_changed`. They follow the same
 * rule as the safety kinds (SMS only when push can't reach the person), so the guardian here, who
 * has no push device, gets them by SMS. Today only `access_changed` is emitted as a notice;
 * identity mails the other two itself, so for them the kind-level check is the proof.
 */
const ACCOUNT_SECURITY = [
  "account.new_sign_in",
  "account.password_changed",
  "account.access_changed",
];
const accessChanged = () =>
  notificationIntent("account", "access_changed", {
    dedupeKey: `ac:${idem()}`,
    recipientUserId: guardian,
    title: "Your access changed",
    body: "Open the app for details.",
    createdAt: at(),
    data: { summary: "Your access changed" },
  } as never);

describe("managed allowance and account security notices", () => {
  const kind = (key: string) => {
    const [category, k] = key.split(".");
    return { category, kind: k } as Pick<NotificationIntent, "category" | "kind">;
  };
  const reached = (channel: "sms" | "whatsapp", key: string) =>
    inTenant((em) => managedQuotaReached(em, W.tenantId, channel, kind(key)));

  it("over the limit the allowance never stops a security notice; other account notices it does", async () => {
    await clearUsage();
    await seedUsage("sms", "schedule.session_changed", limit);
    await seedUsage("whatsapp", "schedule.session_changed", limit);
    for (const key of ACCOUNT_SECURITY) {
      expect(await reached("sms", key), key).toBe(false);
      expect(await reached("whatsapp", key), key).toBe(false);
    }
    expect(await reached("sms", "account.role_changed")).toBe(true);
    expect(await reached("sms", "account.trial_reminder")).toBe(true);
  });

  it("over the limit a security SMS is still sent, and it is not counted", async () => {
    await clearUsage();
    await seedUsage("sms", "schedule.session_changed", limit);
    const before = await inTenant((em) => managedUsed(em, "sms"));
    fakeProviders();
    await deliverIntent(W.tenantId, accessChanged());
    expect(await lastDelivery("account.access_changed", "sms")).toMatchObject({
      status: "sent",
      last_error: null,
    });
    expect(smsCalls()).toHaveLength(1);
    expect(await inTenant((em) => managedUsed(em, "sms"))).toBe(before);
    // ...and an ordinary SMS is still stopped: the exemption is for the security notice only.
    await deliverIntent(W.tenantId, ordinary());
    expect(await lastDelivery("schedule.session_changed", "sms")).toMatchObject({
      status: "skipped",
      last_error: "monthly managed sms limit reached",
    });
    expect(smsCalls()).toHaveLength(1);
  });

  it("a month of security sends alone never puts the academy over its limit", async () => {
    await clearUsage();
    for (const key of ACCOUNT_SECURITY) await seedUsage("sms", key, limit);
    expect(await inTenant((em) => managedUsed(em, "sms"))).toBe(0);
    const items = await inTenant((em) => managedUsage(em, limit));
    expect(items.find((i) => i.channel === "sms")).toMatchObject({
      used: 0,
      notCounted: limit * ACCOUNT_SECURITY.length,
    });
  });

  it("their SMS wording is fixed: an academy override is refused", async () => {
    const save = (key: string) =>
      notifications.saveTemplateCopy(
        {
          idempotencyKey: idem(),
          key,
          locale: "en",
          channel: "sms",
          status: "published",
          body: "Big boot sale this weekend",
        },
        { authData: W.owner },
      );
    // The new sign-in notice is in the editable catalogue: its text wording is refused as fixed.
    await expect(save("account.new_sign_in")).rejects.toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("messages by text use fixed wording"),
    });
    // No key of the three can ever be saved with academy words, catalogue entry or not.
    for (const key of ACCOUNT_SECURITY) await expect(save(key), key).rejects.toBeDefined();
  });
});

describe("managed allowance and the family's check-in notices", () => {
  it("over the limit the opted-in attendance / check-in texts are still sent, and not counted", async () => {
    await clearUsage();
    await seedUsage("sms", "schedule.session_changed", limit);
    const before = await inTenant((em) => managedUsed(em, "sms"));
    fakeProviders();
    for (const [key, make] of Object.entries(ATTENDANCE)) {
      await deliverIntent(W.tenantId, make());
      expect(await lastDelivery(key, "sms"), key).toMatchObject({ status: "sent" });
      expect(await lastDelivery(key, "whatsapp"), key).toMatchObject({ status: "sent" });
    }
    expect(smsCalls()).toHaveLength(Object.keys(ATTENDANCE).length);
    expect(waCalls()).toHaveLength(Object.keys(ATTENDANCE).length);
    expect(await inTenant((em) => managedUsed(em, "sms"))).toBe(before);
    expect(await inTenant((em) => managedUsed(em, "whatsapp"))).toBe(0);
  });

  it("an attendance text still needs the guardian's opt-in: the allowance is the only thing it skips", async () => {
    await clearUsage();
    await inTenant((em) =>
      em.execute(
        `UPDATE preferences SET preference = jsonb_set(preference, '{matrix,attendance}', '{"sms": false, "whatsapp": false}'::jsonb)
          WHERE user_id = ?`,
        [fromPublicId("user", guardian)],
      ),
    );
    try {
      fakeProviders();
      await deliverIntent(W.tenantId, ATTENDANCE["attendance.checked_in"]!());
      expect(smsCalls()).toHaveLength(0);
      expect(waCalls()).toHaveLength(0);
    } finally {
      await inTenant((em) =>
        em.execute(
          `UPDATE preferences SET preference = jsonb_set(preference, '{matrix,attendance}', '{"sms": true, "whatsapp": true}'::jsonb)
            WHERE user_id = ?`,
          [fromPublicId("user", guardian)],
        ),
      );
    }
  });

  /** A queued SMS digest row for `key`, due a minute ago (one send time, so one batch). */
  const due = new Date(Date.now() - 60_000);
  async function queueDigest(key: string) {
    const [category, kind] = key.split(".");
    const nid = newPublicId("notification");
    await inTenant(async (em) => {
      await em.execute(
        `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
         VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, 'x', 'x', '{}'::jsonb, '[]'::jsonb, false, true, ?, now() - interval '1 minute')`,
        [
          fromPublicId("notification", nid),
          fromPublicId("user", guardian),
          category,
          kind,
          `dg:${nid}`,
        ],
      );
      await em.execute(
        `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at)
         VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, 'sms', 'digest', 'queued', '[]'::jsonb, ?, now(), now())`,
        [
          fromPublicId("delivery", newPublicId("delivery")),
          fromPublicId("notification", nid),
          fromPublicId("user", guardian),
          due,
        ],
      );
    });
  }
  const digestRows = () =>
    inTenant((em) =>
      em.execute<{ kind: string; status: string; last_error: string | null }[]>(
        `SELECT n.kind, d.status, d.last_error FROM deliveries d
           JOIN notifications n ON n.id = d.notification_id AND n.tenant_id = d.tenant_id
          WHERE d.recipient_user_id = ? AND d.mode = 'digest' AND d.created_at > now() - interval '1 minute'
          ORDER BY d.created_at`,
        [fromPublicId("user", guardian)],
      ),
    );
  const clearDigests = () =>
    inTenant((em) =>
      em.execute(`DELETE FROM deliveries WHERE mode = 'digest' AND recipient_user_id = ?`, [
        fromPublicId("user", guardian),
      ]),
    );

  it("over the limit a digest of check-in notices only is sent; a mixed digest stays metered", async () => {
    await clearUsage();
    await clearDigests();
    await seedUsage("sms", "schedule.session_changed", limit);
    fakeProviders();
    await queueDigest("attendance.checked_in");
    await queueDigest("attendance.marked_late");
    await sendDigests(W.tenantId);
    expect(smsCalls()).toHaveLength(1);
    for (const r of await digestRows()) expect(r).toMatchObject({ status: "sent" });

    await clearDigests();
    fakeProviders();
    await queueDigest("attendance.checked_in");
    await queueDigest("schedule.session_changed");
    await sendDigests(W.tenantId);
    expect(smsCalls()).toHaveLength(0);
    for (const r of await digestRows())
      expect(r).toMatchObject({
        status: "skipped",
        last_error: "monthly managed sms limit reached",
      });
    await clearDigests();
  });
});

describe("safety and check-in texts use Academorix's fixed wording", () => {
  const save = (
    key: string,
    channel: string,
    status: "published" | "removed",
    body = "x",
    locale = "en",
  ) =>
    notifications.saveTemplateCopy(
      { idempotencyKey: idem(), key, locale, channel, status, body },
      { authData: W.owner },
    );
  const LOCALES = ["en", "ar", "ru"];
  const AD = "Big boot sale this weekend";

  it("saving an SMS or WhatsApp override on the pickup notice is refused; email / push stay editable", async () => {
    for (const channel of ["sms", "whatsapp"])
      await expect(
        save("safeguarding.pickup_notice", channel, "published", AD),
      ).rejects.toMatchObject({
        code: "invalid_argument",
        message: expect.stringContaining("messages by text use fixed wording"),
      });
    await expect(save("attendance.marked_absent", "sms", "published", AD)).rejects.toMatchObject({
      code: "invalid_argument",
    });
    // Removing (back to the standard text) is always allowed; push wording stays the academy's.
    await expect(save("safeguarding.pickup_notice", "sms", "removed")).resolves.toBeDefined();
    await expect(
      save("safeguarding.pickup_notice", "push", "published", "Collected"),
    ).resolves.toBeDefined();
    await save("safeguarding.pickup_notice", "push", "removed");
  });

  it("an override already stored for the pickup SMS is never sent", async () => {
    await clearUsage();
    await inTenant((em) =>
      em.execute(
        `INSERT INTO notification_template_overrides (tenant_id, key, channel, locale, status, subject, body, version, updated_by, updated_at)
         SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'safeguarding.pickup_notice', 'sms', l, 'published', NULL, ?, 1, ?, now()
           FROM unnest(ARRAY['en', 'ar', 'ru']) AS l
         ON CONFLICT DO NOTHING`,
        [AD, fromPublicId("user", guardian)],
      ),
    );
    try {
      fakeProviders();
      await deliverIntent(W.tenantId, SAFETY["safeguarding.pickup_notice"]!());
      expect(smsBodies()).toHaveLength(1);
      expect(smsBodies()[0]).not.toContain(AD);
    } finally {
      await inTenant((em) =>
        em.execute(
          `DELETE FROM notification_template_overrides WHERE key = 'safeguarding.pickup_notice' AND channel = 'sms'`,
        ),
      );
    }
  });

  it("an ordinary kind's SMS override still works", async () => {
    await clearUsage();
    // Whatever language the guardian reads, the academy's words are there.
    for (const l of LOCALES) await save("schedule.session_changed", "sms", "published", AD, l);
    try {
      fakeProviders();
      await deliverIntent(W.tenantId, ordinary());
      expect(smsBodies()).toHaveLength(1);
      expect(smsBodies()[0]).toContain(AD);
    } finally {
      for (const l of LOCALES) await save("schedule.session_changed", "sms", "removed", "x", l);
    }
  });
});

describe("the console's usage figure", () => {
  it("reports never-metered sends apart, so used + notCounted matches the provider bill", async () => {
    await clearUsage();
    await seedUsage("sms", "schedule.session_changed", 3);
    await seedUsage("sms", "safeguarding.pickup_notice", 2);
    await seedUsage("sms", "attendance.checked_in", 1);
    const items = await inTenant((em) => managedUsage(em, limit));
    expect(items.find((i) => i.channel === "sms")).toEqual({
      channel: "sms",
      used: 3,
      notCounted: 3,
      limit,
    });
    expect(items.find((i) => i.channel === "whatsapp")).toMatchObject({ used: 0, notCounted: 0 });
  });
});
