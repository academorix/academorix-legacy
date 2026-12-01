import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  defaultPreference,
  localMinutes,
  notificationIntent,
  shouldDeliver,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications, settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { getOrm as iamOrm } from "../../../../../identity/iam/src/database/orm";
import { db as identityDb } from "../../../../../identity/accounts/src/infra/database";
import { getOrm as identityOrm } from "../../../../../identity/accounts/src/database/orm";
import { deliverIntent } from "../services/core.service";
import { getOrm } from "../../../database/orm";

/*
 * Characterisation of `emitIntents`: for a fixture of mixed recipients (family with a device,
 * muted, no device, digest, quiet hours, marketing with and without consent, messages, a
 * guardian's child paused, each channel, the academy's switches, a sandbox academy's staff and
 * family, a duplicate dedupe key) the exact rows each recipient gets: the inbox row and the
 * delivery rows, ids and clock values replaced by labels. It was written against the per-recipient
 * pipeline FIRST (`__snapshots__/fanout-rows.json` came from that code) and must stay identical
 * when the pipeline is batched per chunk. No real email, text or push: the test providers only.
 */

interface Tenant {
  tenantId: string;
  owner: ReturnType<typeof authAs>;
  rootPath: string;
  rootScopeId: string;
}

async function provision(label: string, setupMode: boolean): Promise<Tenant> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
    ...(setupMode ? { setupMode: true } : {}),
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia Owner",
  });
  return { tenantId: t.tenantId, owner, rootPath: t.rootPath, rootScopeId: t.rootScopeId };
}

const user = () => newPublicId("user");

async function sql(tenantId: string, text: string, params: unknown[] = []) {
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.execute(text, params));
}

/** Every user gets an explicit preference with quiet hours off (the clock must not matter). */
async function setPreference(tenantId: string, userId: string, patch: Record<string, unknown>) {
  const base = {
    timezone: "Asia/Dubai",
    quietHours: { enabled: false, start: "22:00", end: "07:00" },
  };
  await sql(
    tenantId,
    `INSERT INTO preferences (tenant_id, user_id, preference, updated_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, now())
     ON CONFLICT (tenant_id, user_id) DO UPDATE SET preference = EXCLUDED.preference, updated_at = now()`,
    [fromPublicId("user", userId), JSON.stringify({ ...base, ...patch })],
  );
}

async function setDefaults(tenantId: string) {
  await sql(
    tenantId,
    `INSERT INTO academy_defaults (tenant_id, settings, updated_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::jsonb, now())
     ON CONFLICT (tenant_id) DO UPDATE SET settings = EXCLUDED.settings`,
    [JSON.stringify({ quietHours: { enabled: false, start: "22:00", end: "07:00" } })],
  );
}

let device = 0;
async function addDevice(tenantId: string, userId: string, revoked = false) {
  device += 1;
  await sql(
    tenantId,
    `INSERT INTO push_devices (id, tenant_id, user_id, platform, token, created_at, revoked_at)
     VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 'ios', ?, now(), ${revoked ? "now()" : "NULL"})`,
    [
      fromPublicId("pushDevice", newPublicId("pushDevice")),
      fromPublicId("user", userId),
      `ExponentPushToken[fixture-${device}]`,
    ],
  );
}

async function setConsent(tenantId: string, userId: string, channel: string, value: string) {
  await sql(
    tenantId,
    `INSERT INTO marketing_consents (tenant_id, user_id, channel, value, at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, now())`,
    [fromPublicId("user", userId), channel, value],
  );
}

const AT = "2026-11-17T09:00:00.000Z";
const mk = (key: string, recipientUserId: string, over: Record<string, unknown> = {}) => ({
  category: "payments",
  kind: "invoice_issued",
  dedupeKey: key,
  recipientUserId,
  title: `Invoice ${key}`,
  body: "AED 189.00, due soon",
  data: { invoiceId: "inv_x", amountMinor: 18_900, currency: "AED", dueOn: "2026-10-05" },
  createdAt: AT,
  ...over,
});

const ids = new Map<string, string>();
const label = (userId: string, name: string) => {
  ids.set(fromPublicId("user", userId), name);
  return userId;
};

/** The rows of one tenant, readable and free of ids, random values and the clock. */
async function rowsOf(tenantId: string, ran: { from: number; to: number }) {
  const notes = (await sql(
    tenantId,
    `SELECT id::text AS id, recipient_user_id::text AS recipient, category, kind, title, body,
            athlete_id::text AS athlete, data, deep_link, actions, mandatory, in_inbox,
            dedupe_key, created_at, ai
       FROM notifications ORDER BY dedupe_key`,
  )) as Record<string, unknown>[];
  const dels = (await sql(
    tenantId,
    `SELECT d.notification_id::text AS notification, d.recipient_user_id::text AS recipient,
            d.channel, d.mode, d.status, d.attempts, d.provider_ref, d.send_at, d.next_retry_at,
            d.last_error, d.created_at, d.updated_at, d.provider, d.account_model, d.units, d.to_hash,
            n.dedupe_key
       FROM deliveries d JOIN notifications n ON n.id = d.notification_id
      ORDER BY n.dedupe_key, d.channel, d.mode`,
  )) as Record<string, unknown>[];
  const noteLabel = new Map(notes.map((n) => [n.id as string, String(n.dedupe_key)]));
  const when = (v: unknown) => {
    if (v === null || v === undefined) return null;
    const t = new Date(v as string).getTime();
    if (t === new Date(AT).getTime()) return "intent-time";
    if (t >= ran.from - 60_000 && t <= ran.to + 60_000) return "now";
    return t > ran.to ? "later" : "earlier";
  };
  const who = (v: unknown) => ids.get(String(v)) ?? String(v);
  const text = (v: unknown) =>
    JSON.stringify(v)
      .replace(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
        (m) => ids.get(m) ?? "<id>",
      )
      .replace(/[a-z]{2,4}_[0-9a-z]{24,}/g, "<public id>")
      .replace(/ExponentPushToken\[[^\]]*\]/g, "<token>");
  return {
    notifications: notes.map((n) => ({
      recipient: who(n.recipient),
      category: n.category,
      kind: n.kind,
      title: n.title,
      body: n.body,
      athlete: n.athlete ? "<athlete>" : null,
      data: JSON.parse(text(n.data)),
      deepLink: JSON.parse(text(n.deep_link)),
      actions: n.actions,
      mandatory: n.mandatory,
      inInbox: n.in_inbox,
      dedupeKey: n.dedupe_key,
      createdAt: when(n.created_at),
      ai: n.ai,
    })),
    deliveries: dels.map((d) => ({
      notification: noteLabel.get(String(d.notification)),
      recipient: who(d.recipient),
      channel: d.channel,
      mode: d.mode,
      status: d.status,
      attempts: JSON.parse(text(d.attempts)).map((a: { at: string }) => ({
        ...a,
        at: when(a.at),
      })),
      providerRef:
        d.provider_ref === null
          ? null
          : String(d.provider_ref) === toPublicId("notification", String(d.notification))
            ? "<the notification>"
            : String(d.provider_ref).replace(/expo_fake_[0-9a-f]+/, "expo_fake"),
      sendAt: when(d.send_at),
      nextRetryAt: when(d.next_retry_at),
      lastError: d.last_error,
      createdAt: when(d.created_at),
      updatedAt: when(d.updated_at),
      provider: d.provider,
      accountModel: d.account_model,
      units: d.units,
      toHash: d.to_hash,
    })),
  };
}

let live: Tenant;
let sandbox: Tenant;
const result: Record<string, unknown> = {};

beforeAll(async () => {
  live = await provision("fanl", false);
  sandbox = await provision("fans", true);
  await setDefaults(live.tenantId);
  await setDefaults(sandbox.tenantId);
}, 120_000);

describe("emitIntents rows per recipient (characterisation)", () => {
  it("a live academy: mixed recipients, every channel, duplicates", async () => {
    const t = live.tenantId;
    const pushFam = label(user(), "pushFam");
    const mutedFam = label(user(), "mutedFam");
    const noDev = label(user(), "noDev");
    const digestFam = label(user(), "digestFam");
    const quietFam = label(user(), "quietFam");
    const mktYes = label(user(), "mktYes");
    const mktNo = label(user(), "mktNo");
    const msgDev = label(user(), "msgDev");
    const msgNo1 = label(user(), "msgNo1");
    const msgNo2 = label(user(), "msgNo2");
    const defaults = label(user(), "defaults");
    const paused = label(user(), "paused");
    const revoked = label(user(), "revokedDevice");
    const staff = label(user(), "staff");
    const dup = label(user(), "dup");
    const athlete = newPublicId("athlete");
    ids.set(fromPublicId("athlete", athlete), "<athlete>");

    for (const u of [pushFam, noDev, mktYes, mktNo, msgDev, msgNo1, msgNo2, staff, dup, revoked])
      await setPreference(t, u, {});
    await setPreference(t, mutedFam, { matrix: { payments: { email: false, push: false } } });
    await setPreference(t, digestFam, { mode: { payments: "digest" } });
    // Quiet from six hours before the academy's clock to six hours after it: the run is always
    // inside the window (a fixed 00:00 to 23:59 left out the minute 23:59 Dubai every day).
    const dubai = localMinutes(new Date(), "Asia/Dubai");
    const clock = (m: number) =>
      `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    await setPreference(t, quietFam, {
      quietHours: {
        enabled: true,
        start: clock((dubai + 1440 - 360) % 1440),
        end: clock((dubai + 360) % 1440),
      },
    });
    await setPreference(t, paused, { children: { [athlete]: { paused: true } } });
    for (const u of [pushFam, mutedFam, digestFam, quietFam, mktYes, msgDev, staff, paused])
      await addDevice(t, u);
    await addDevice(t, revoked, true);
    await setConsent(t, mktYes, "email", "opt_in");
    await setConsent(t, mktNo, "email", "opt_out");
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "notifications.urgentAccountIgnoresQuietHours",
        value: false,
      },
      { authData: live.owner },
    );

    const failed = { invoiceId: "inv_y", amountMinor: 100, currency: "AED" };
    const intents = [
      mk("fam-invoice", pushFam),
      mk("muted-invoice", mutedFam),
      mk("nodev-invoice", noDev),
      mk("digest-invoice", digestFam),
      mk("quiet-invoice", quietFam),
      mk("defaults-invoice", defaults),
      mk("revoked-invoice", revoked),
      mk("staff-invoice", staff),
      mk("quiet-failed", quietFam, { kind: "payment_failed", data: failed }),
      mk("muted-failed", mutedFam, { kind: "payment_failed", data: failed }),
      mk("only-inapp", pushFam, { channels: ["in_app"] }),
      mk("push-email", noDev, { channels: ["push", "email"] }),
      mk("sms-wa", pushFam, { channels: ["in_app", "sms", "whatsapp"] }),
      mk("mkt-yes", mktYes, {
        category: "marketing",
        kind: "promotion",
        title: "Camp",
        body: "Summer camp",
        data: { campaignId: "c1", sendId: "s1", unsubscribeUrl: "https://example.test/u" },
      }),
      mk("mkt-no", mktNo, {
        category: "marketing",
        kind: "promotion",
        title: "Camp",
        body: "Summer camp",
        data: { campaignId: "c1", sendId: "s1", unsubscribeUrl: "https://example.test/u" },
      }),
      mk("msg-dev", msgDev, {
        category: "messages",
        kind: "message",
        title: "New message",
        body: "You have a message",
        data: { threadId: "thr_1", fromName: "Coach" },
      }),
      mk("msg-no-1", msgNo1, {
        category: "messages",
        kind: "message",
        title: "New message",
        body: "You have a message",
        data: { threadId: "thr_2", fromName: "Coach" },
      }),
      mk("msg-no-2", msgNo1, {
        category: "messages",
        kind: "message",
        title: "New message",
        body: "You have a message",
        data: { threadId: "thr_2", fromName: "Coach" },
      }),
      mk("msg-no-3", msgNo2, {
        category: "messages",
        kind: "message",
        title: "New message",
        body: "You have a message",
        data: { threadId: "thr_3", fromName: "Coach" },
      }),
      mk("emerg-dev", pushFam, {
        category: "safeguarding",
        kind: "emergency_alert",
        title: "Lightning",
        body: "Training is paused",
        data: { broadcastId: "bc_1", requiresAck: true },
      }),
      mk("emerg-nodev", noDev, {
        category: "safeguarding",
        kind: "emergency_alert",
        title: "Lightning",
        body: "Training is paused",
        data: { broadcastId: "bc_1", requiresAck: true },
      }),
      mk("emerg-muted", mutedFam, {
        category: "safeguarding",
        kind: "emergency_alert",
        title: "Lightning",
        body: "Training is paused",
        data: { broadcastId: "bc_1", requiresAck: true },
      }),
      mk("emerg-defaults", defaults, {
        category: "safeguarding",
        kind: "emergency_alert",
        title: "Lightning",
        body: "Training is paused",
        data: { broadcastId: "bc_1", requiresAck: true },
      }),
      mk("child-paused", paused, { athleteId: athlete }),
      mk("ai-hint", pushFam, {
        ai: { kind: "draft_reply", recordRef: "rec_1" },
        athleteId: null,
      }),
      mk("family-copy", pushFam, {
        category: "schedule",
        kind: "session_created",
        title: "New session",
        body: "A session was added",
        data: {
          eventId: "evt_1",
          title: "U10 training",
          startsAt: "2026-12-01T14:00:00.000Z",
          endsAt: "2026-12-01T15:00:00.000Z",
        },
      }),
      mk("invite", noDev, {
        category: "announcements",
        kind: "family_invite",
        title: "Welcome",
        body: "Join us",
        data: { link: "https://example.test/i/1" },
      }),
      mk("dup", dup),
      mk("dup", dup, { title: "Invoice dup again" }),
    ];
    const from = Date.now();
    const first = await notifications.emitIntents(
      { intents: intents as never },
      {
        authData: live.owner,
      },
    );
    const second = await notifications.emitIntents(
      { intents: [mk("fam-invoice", pushFam), mk("dup", dup), mk("late", pushFam)] as never },
      { authData: live.owner },
    );
    result.liveCounts = { first, second };
    result.live = await rowsOf(t, { from, to: Date.now() });
    expect(first.delivered + first.duplicates).toBe(intents.length);
  }, 240_000);

  it("a sandbox academy: staff get every channel, a family member only the inbox", async () => {
    const t = sandbox.tenantId;
    const staffUser = label(user(), "sbStaff");
    const family = label(user(), "sbFamily");
    // A console role in this academy: a row in iam's grants (the staff of a sandbox academy).
    await withTenant(await iamOrm(), { tenantID: t }, (em) =>
      em.execute(
        `INSERT INTO grants (id, tenant_id, scope_id, scope_path, subject_user_id, role, created_at, updated_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, 'owner', now(), now())`,
        [
          fromPublicId("grant", newPublicId("grant")),
          fromPublicId("tenant", t),
          fromPublicId("scope", sandbox.rootScopeId),
          sandbox.rootPath,
          fromPublicId("user", staffUser),
        ],
      ),
    );
    for (const u of [staffUser, family]) {
      await setPreference(t, u, {});
      await addDevice(t, u);
    }
    const intents = [
      mk("sb-staff", staffUser),
      mk("sb-family", family),
      mk("sb-family-emerg", family, {
        category: "safeguarding",
        kind: "emergency_alert",
        title: "Lightning",
        body: "Training is paused",
        data: { broadcastId: "bc_2", requiresAck: true },
      }),
    ];
    const from = Date.now();
    result.sandboxCounts = await notifications.emitIntents(
      { intents: intents as never },
      {
        authData: sandbox.owner,
      },
    );
    result.sandbox = await rowsOf(t, { from, to: Date.now() });
    expect(Object.keys(result.sandbox as object)).toEqual(["notifications", "deliveries"]);
  }, 120_000);

  it("rows are exactly the recorded ones", async () => {
    expect(Object.keys(result)).toEqual(["liveCounts", "live", "sandboxCounts", "sandbox"]);
    await expect(`${JSON.stringify(result, null, 2)}\n`).toMatchFileSnapshot(
      "./__snapshots__/fanout-rows.json",
    );
  });
});

describe("emitIntents over several chunks", () => {
  it("every recipient of a long request gets one inbox row; a re-send and a bad category change nothing", async () => {
    const t = await provision("fanc", false);
    const people = Array.from({ length: 230 }, () => user());
    const intents = people.map((u, i) => mk(`long-${i}`, u));
    const count = async () =>
      (
        (await sql(t.tenantId, `SELECT count(*)::int AS n FROM notifications`)) as { n: number }[]
      )[0]!.n;
    const first = await notifications.emitIntents(
      { intents: intents as never },
      {
        authData: t.owner,
      },
    );
    expect(first).toEqual({ delivered: 230, duplicates: 0 });
    expect(await count()).toBe(230);
    // The same request again, with one new recipient at the end: 230 duplicates, 1 delivered.
    const again = await notifications.emitIntents(
      { intents: [...intents, mk("long-new", user())] as never },
      { authData: t.owner },
    );
    expect(again).toEqual({ delivered: 1, duplicates: 230 });
    // A bad category anywhere refuses the whole request before anything is written.
    await expect(
      notifications.emitIntents(
        { intents: [mk("fresh", user()), mk("bad", user(), { category: "nope" })] as never },
        { authData: t.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    expect(await count()).toBe(231);
    // Another academy sees none of it.
    const other = await provision("fanx", false);
    expect(
      (
        (await sql(other.tenantId, `SELECT count(*)::int AS n FROM notifications`)) as {
          n: number;
        }[]
      )[0]!.n,
    ).toBe(0);
  }, 240_000);
});

/*
 * Condition 2 of the option (b) plan: the batched path (`notifications.emitIntents` ->
 * `deliverIntents`) and the one-by-one path (`deliverIntent`, looped) must give the IDENTICAL
 * inbox rows and delivery rows for ONE fixed fixture of mixed recipients. The fixture is built
 * twice, in two academies set up the same way (and in two sandbox academies); academy A goes
 * through the batched path, academy B through a loop of `deliverIntent`. Ids, tenant ids, the
 * clock and every per-academy value are replaced by the fixture's labels, then the rows are
 * compared one by one. The channel an academy does not have is SMS (no verified provider: the
 * academy's own state, `channelAvailability` reads `loadSmsConfig`), asked for by intents that
 * list `sms` / `whatsapp` among their channels.
 */
describe("batched and one-by-one delivery give the same rows", () => {
  const publicLabels = new Map<string, string>();
  const named = (userId: string, name: string) => {
    publicLabels.set(userId, name);
    return label(userId, name);
  };
  /** A recipient's id inside a dedupe key (`emergency_alert:<broadcast>:<recipient>`) becomes its label. */
  const norm = (s: string) => {
    let out = s;
    for (const [id, name] of publicLabels) out = out.split(id).join(`<${name}>`);
    return out;
  };
  const emergency = (key: string, recipient: string, over: Record<string, unknown> = {}) =>
    mk(key, recipient, {
      category: "safeguarding",
      kind: "emergency_alert",
      title: "Lightning",
      body: "Training is paused",
      data: { broadcastId: "bc_cmp", requiresAck: true },
      athleteId: null,
      ...over,
    });
  const marketing = (key: string, recipient: string) =>
    mk(key, recipient, {
      category: "marketing",
      kind: "promotion",
      title: "Camp",
      body: "Summer camp",
      data: { campaignId: "c1", sendId: "s1", unsubscribeUrl: "https://example.test/u" },
    });

  let a: Tenant;
  let b: Tenant;
  let sbA: Tenant;
  let sbB: Tenant;

  beforeAll(async () => {
    a = await provision("fcma", false);
    b = await provision("fcmb", false);
    sbA = await provision("fcsa", true);
    sbB = await provision("fcsb", true);
    for (const t of [a, b, sbA, sbB]) await setDefaults(t.tenantId);
  }, 180_000);

  /** The same people, preferences, devices and consents in one academy, and the intents for them. */
  async function liveFixture(t: Tenant) {
    const id = t.tenantId;
    const p = {
      pushFam: named(user(), "pushFam"),
      mutedFam: named(user(), "mutedFam"),
      mutedAll: named(user(), "mutedAll"),
      noDev: named(user(), "noDev"),
      revoked: named(user(), "revokedDevice"),
      quietFam: named(user(), "quietFam"),
      digestFam: named(user(), "digestFam"),
      twoKids: named(user(), "guardianOfTwo"),
      defaults: named(user(), "defaults"),
      mktYes: named(user(), "mktYes"),
      mktNo: named(user(), "mktNo"),
      mktNone: named(user(), "mktNone"),
    };
    for (const u of [p.pushFam, p.noDev, p.revoked, p.twoKids, p.mktYes, p.mktNo, p.mktNone])
      await setPreference(id, u, {});
    await setPreference(id, p.mutedFam, { matrix: { payments: { email: false, push: false } } });
    await setPreference(id, p.mutedAll, {
      matrix: {
        payments: { email: false, push: false },
        safeguarding: { in_app: false, email: false, push: false },
      },
    });
    await setPreference(id, p.digestFam, { mode: { payments: "digest" } });
    await setPreference(id, p.quietFam, {
      quietHours: { enabled: true, start: "00:00", end: "23:59" },
    });
    // `defaults` has no preference row at all: the academy's defaults apply.
    for (const u of [
      p.pushFam,
      p.mutedFam,
      p.mutedAll,
      p.quietFam,
      p.digestFam,
      p.twoKids,
      p.defaults,
      p.mktYes,
      p.mktNo,
      p.mktNone,
    ])
      await addDevice(id, u);
    await addDevice(id, p.revoked, true);
    await setConsent(id, p.mktYes, "email", "opt_in");
    await setConsent(id, p.mktNo, "email", "opt_out");

    const failed = { invoiceId: "inv_y", amountMinor: 100, currency: "AED" };
    const alert = (u: string, over: Record<string, unknown> = {}) =>
      emergency(`emergency_alert:bc_cmp:${u}`, u, over);
    const intents = [
      // The emergency broadcast: one intent per recipient; the guardian of two athletes is
      // listed twice (once per athlete) under the same dedupe key, as the domain builds it.
      alert(p.pushFam),
      alert(p.mutedFam),
      alert(p.mutedAll),
      alert(p.noDev),
      alert(p.revoked),
      alert(p.quietFam),
      alert(p.digestFam),
      alert(p.defaults),
      alert(p.twoKids),
      alert(p.twoKids, { body: "Training is paused (second athlete)" }),
      // The same alert asking for the channels the academy does not have.
      emergency(`emergency_alert:bc_cmp_text:${p.pushFam}`, p.pushFam, {
        channels: ["in_app", "push", "sms", "whatsapp"],
      }),
      // Everything else, so the comparison is not emergency-only.
      mk("inv-push", p.pushFam),
      mk("inv-muted", p.mutedFam),
      mk("inv-nodev", p.noDev),
      mk("inv-revoked", p.revoked),
      mk("inv-quiet", p.quietFam),
      mk("inv-digest", p.digestFam),
      mk("inv-defaults", p.defaults),
      mk("failed-quiet", p.quietFam, { kind: "payment_failed", data: failed }),
      mk("failed-muted", p.mutedFam, { kind: "payment_failed", data: failed }),
      mk("text-only", p.noDev, { channels: ["sms", "whatsapp"] }),
      mk("inapp-sms", p.pushFam, { channels: ["in_app", "sms"] }),
      marketing("mkt-yes", p.mktYes),
      marketing("mkt-no", p.mktNo),
      marketing("mkt-none", p.mktNone),
      mk("session", p.pushFam, {
        category: "schedule",
        kind: "session_created",
        title: "New session",
        body: "A session was added",
        data: {
          eventId: "evt_1",
          title: "U10 training",
          startsAt: "2026-12-01T14:00:00.000Z",
          endsAt: "2026-12-01T15:00:00.000Z",
        },
      }),
    ];
    return { p, intents };
  }

  /** A staff member (a console role in iam) and a family member of a sandbox academy. */
  async function sandboxFixture(t: Tenant) {
    const id = t.tenantId;
    const staff = named(user(), "sbStaff");
    const family = named(user(), "sbFamily");
    await withTenant(await iamOrm(), { tenantID: id }, (em) =>
      em.execute(
        `INSERT INTO grants (id, tenant_id, scope_id, scope_path, subject_user_id, role, created_at, updated_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, 'owner', now(), now())`,
        [
          fromPublicId("grant", newPublicId("grant")),
          fromPublicId("tenant", id),
          fromPublicId("scope", t.rootScopeId),
          t.rootPath,
          fromPublicId("user", staff),
        ],
      ),
    );
    for (const u of [staff, family]) {
      await setPreference(id, u, {});
      await addDevice(id, u);
    }
    const intents = [
      emergency(`emergency_alert:bc_cmp_sb:${staff}`, staff),
      emergency(`emergency_alert:bc_cmp_sb:${family}`, family),
      mk("sb-staff", staff),
      mk("sb-family", family),
    ];
    return { intents };
  }

  /** The rows of one academy with every per-academy value replaced, in a fixed order. */
  async function normalised(t: Tenant, ran: { from: number; to: number }) {
    const rows = await rowsOf(t.tenantId, ran);
    const byText = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
    return {
      notifications: rows.notifications
        .map((n) => ({ ...n, dedupeKey: norm(String(n.dedupeKey)) }))
        .sort((x, y) => byText(`${x.recipient}|${x.dedupeKey}`, `${y.recipient}|${y.dedupeKey}`)),
      deliveries: rows.deliveries
        .map((d) => ({ ...d, notification: norm(String(d.notification)) }))
        .sort((x, y) =>
          byText(
            `${x.notification}|${x.recipient}|${x.channel}|${x.mode}`,
            `${y.notification}|${y.recipient}|${y.channel}|${y.mode}`,
          ),
        ),
    };
  }

  /** The two paths over one set of intents: A batched (`emitIntents`), B one by one (`deliverIntent`). */
  async function both(tenantA: Tenant, tenantB: Tenant, intentsA: unknown[], intentsB: unknown[]) {
    const fromA = Date.now();
    const sent = await notifications.emitIntents(
      { intents: intentsA as never },
      { authData: tenantA.owner },
    );
    const ranA = { from: fromA, to: Date.now() };
    const fromB = Date.now();
    const now = new Date();
    const results = [];
    for (const i of intentsB) results.push(await deliverIntent(tenantB.tenantId, i as never, now));
    const ranB = { from: fromB, to: Date.now() };
    return {
      sent,
      results,
      rowsA: await normalised(tenantA, ranA),
      rowsB: await normalised(tenantB, ranB),
    };
  }

  /** The explicit promises about an emergency alert, read from one academy's normalised rows. */
  function assertAlertsVisible(
    rows: Awaited<ReturnType<typeof normalised>>,
    recipients: string[],
    keyPrefix: string,
  ) {
    for (const name of recipients) {
      const inbox = rows.notifications.filter(
        (n) => n.recipient === name && String(n.dedupeKey).startsWith(keyPrefix),
      );
      // One alert per person and broadcast, in the inbox, mandatory.
      expect(inbox, `${name} inbox rows`).toHaveLength(1);
      expect(inbox[0]).toMatchObject({ mandatory: true, inInbox: true, athlete: null });
      const dels = rows.deliveries.filter(
        (d) => d.recipient === name && String(d.notification).startsWith(keyPrefix),
      );
      const inApp = dels.filter((d) => d.channel === "in_app");
      expect(inApp, `${name} in_app deliveries`).toHaveLength(1);
      expect(inApp[0]).toMatchObject({ status: "delivered", mode: "instant" });
      // Quiet hours, a digest or a mute never hold or fold an alert back.
      for (const d of dels) {
        expect(d.mode, `${name} ${d.channel} mode`).toBe("instant");
        expect(d.sendAt, `${name} ${d.channel} sendAt`).not.toBe("later");
      }
    }
  }

  /**
   * A real member with an email address in both academies: one identity user row (so both paths hash
   * the same address) and an active membership in each.
   */
  async function mailMember(...ts: Tenant[]): Promise<string> {
    const userId = newPublicId("user");
    await identityDb.exec`
      INSERT INTO "user" (id, name, email, "emailVerified")
      VALUES (${fromPublicId("user", userId)}, 'Mail Guardian', ${`${testSlug("fcmail")}@example.test`}, true)`;
    for (const t of ts)
      await withTenant(await identityOrm(), { tenantID: t.tenantId }, (em) =>
        em.execute(
          `INSERT INTO memberships (id, tenant_id, user_id, status, created_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, 'active', now())`,
          [
            fromPublicId("tenantMember", newPublicId("tenantMember")),
            fromPublicId("tenant", t.tenantId),
            fromPublicId("user", userId),
          ],
        ),
      );
    return userId;
  }

  it("a recipient with an email address: the same email row on both paths, and the address is found (follow-up 11)", async () => {
    // Every other fixture recipient has no address, so their email rows end "no address" on both paths
    // alike; this one reads identity's contacts through the batch (prefetchPeople) and one by one.
    const mail = named(await mailMember(a, b), "mailFam");
    const alert = emergency(`emergency_alert:bc_mail:${mail}`, mail);
    const run = await both(a, b, [alert], [alert]);
    expect(run.rowsA.deliveries).toEqual(run.rowsB.deliveries);
    const email = run.rowsA.deliveries.filter(
      (d) => d.recipient === "mailFam" && d.channel === "email",
    );
    expect(email, "the alert plans an email").toHaveLength(1);
    // The address was found on the batched path: the row reaches the provider step (no provider is set
    // up in tests, so "skipped"), never the address-less "bounced".
    expect(email[0]!.status, String(email[0]!.lastError)).not.toBe("bounced");
    expect(String(email[0]!.lastError)).not.toMatch(/no email address/);
  }, 120_000);

  it("a live academy: opted out, no device, revoked device, quiet hours, a guardian of two athletes, unavailable channels, other categories", async () => {
    const fa = await liveFixture(a);
    const fb = await liveFixture(b);
    expect(fa.intents).toHaveLength(fb.intents.length);

    const run = await both(a, b, fa.intents, fb.intents);
    expect(run.sent.delivered + run.sent.duplicates).toBe(fa.intents.length);
    expect(run.results.filter((r) => r.duplicate)).toHaveLength(run.sent.duplicates);
    // The one duplicate is the guardian's second athlete, on both paths.
    expect(run.sent).toEqual({ delivered: fa.intents.length - 1, duplicates: 1 });
    expect(run.results.filter((r) => r.duplicate)).toHaveLength(1);

    // Row for row: the same notifications, the same deliveries.
    expect(run.rowsA.notifications).toEqual(run.rowsB.notifications);
    expect(run.rowsA.deliveries).toEqual(run.rowsB.deliveries);
    expect(run.rowsA.notifications.length).toBeGreaterThan(20);
    expect(run.rowsA.deliveries.length).toBeGreaterThan(40);
    // The fixture really exercises the held-back modes (quiet hours defer, a digest folds), so
    // the equality above is not trivially about instant rows only.
    const modes = new Set(run.rowsA.deliveries.map((d) => d.mode));
    expect(modes.has("deferred")).toBe(true);
    expect(modes.has("digest")).toBe(true);

    const alertPeople = [
      "pushFam",
      "mutedFam",
      "mutedAll",
      "noDev",
      "revokedDevice",
      "quietFam",
      "digestFam",
      "defaults",
      "guardianOfTwo",
    ];
    for (const rows of [run.rowsA, run.rowsB]) {
      // The guardian of two athletes: ONE alert (inbox row and in_app delivery), the first one's words.
      const guardian = rows.notifications.filter(
        (n) =>
          n.recipient === "guardianOfTwo" &&
          String(n.dedupeKey).includes("emergency_alert:bc_cmp:"),
      );
      expect(guardian).toHaveLength(1);
      expect(guardian[0]!.body).toBe("Training is paused");
      // Every alert recipient has the inbox row and the in_app delivery, instant, never held.
      assertAlertsVisible(rows, alertPeople, "emergency_alert:bc_cmp:<");
      // A mute does not hide it: in_app, push (where there is a live device) and email stay.
      for (const name of ["mutedFam", "mutedAll"]) {
        const channels = rows.deliveries
          .filter(
            (d) =>
              d.recipient === name && String(d.notification).startsWith("emergency_alert:bc_cmp:<"),
          )
          .map((d) => d.channel);
        expect(channels.sort(), `${name} alert channels`).toEqual(["email", "in_app", "push"]);
      }
      // No live device (ACA-2251): nothing is sent or queued on push. The plan's push skip is written
      // as exactly ONE skipped push row, "no registered device" (channels.ts `NO_PUSH_DEVICE`): the
      // outbox `reportUndeliveredEmergencies` reads, so the roll-call shows "not delivered, no working
      // device" and nobody is dropped silently.
      // An emergency never ends at "no device": the other channels still carry it. Safeguarding is
      // mandatory, so in_app and email are forced (`MANDATORY_CHANNELS`); the SMS fallback
      // (`TEXT_POLICY` "fallback": SMS only when push can't reach) gets no row here only because this
      // academy has no SMS set up (no sms rows at all, asserted below).
      for (const name of ["noDev", "revokedDevice"]) {
        const dels = rows.deliveries.filter(
          (d) =>
            d.recipient === name && String(d.notification).startsWith("emergency_alert:bc_cmp:<"),
        );
        const push = dels.filter((d) => d.channel === "push");
        expect(
          push.filter((d) => d.status !== "skipped"),
          `${name} push sent or queued`,
        ).toEqual([]);
        expect(push, `${name} push rows`).toHaveLength(1);
        expect(push[0], `${name} skipped push row`).toMatchObject({
          mode: "instant",
          status: "skipped",
          lastError: "no registered device",
          providerRef: null,
          nextRetryAt: null,
        });
        expect(push[0]?.attempts, `${name} skipped push attempts`).toEqual([
          { at: "now", error: "no registered device", status: "skipped" },
        ]);
        // The fallback channels: the inbox (delivered, asserted in `assertAlertsVisible`) and the
        // email, planned and attempted at once (it reached the address lookup: this fixture's people
        // have no address, so it bounces there, never skipped by the plan).
        expect(dels.map((d) => d.channel).sort(), `${name} alert channels`).toEqual([
          "email",
          "in_app",
          "push",
        ]);
        const email = dels.filter((d) => d.channel === "email");
        expect(email, `${name} email rows`).toHaveLength(1);
        expect(email[0], `${name} email row`).toMatchObject({
          mode: "instant",
          sendAt: "now",
          status: "bounced",
          lastError: "no email address for the recipient in this academy",
        });
      }
      // The channel the academy has not set up (sms) never gets a delivery row, the inbox does.
      const text = rows.deliveries.filter((d) => d.channel === "sms");
      expect(text).toEqual([]);
      const textAlert = rows.deliveries.filter((d) =>
        String(d.notification).startsWith("emergency_alert:bc_cmp_text:"),
      );
      expect(textAlert.map((d) => d.channel)).toContain("in_app");
      expect(textAlert.map((d) => d.channel)).not.toContain("sms");
      // Marketing: consent decides, in both layers, on both paths.
      const mkt = (key: string) =>
        rows.deliveries.filter((d) => d.notification === key).map((d) => `${d.channel}`);
      expect(mkt("mkt-no")).not.toContain("email");
      expect(mkt("mkt-none")).not.toContain("email");
    }
  }, 360_000);

  it("a zero-device emergency recipient: push is the one skip, the inbox and email stay, and SMS when the academy has it (ACA-2251)", () => {
    // Both paths plan with the same `shouldDeliver`, `pushPermitted` = a live (unrevoked) device
    // (core.ts `deliverIntent`, fanout.ts). This pins the plan the rows above come from, including
    // the SMS fallback the fixture academy cannot show (it has no SMS set up).
    const intent = notificationIntent("safeguarding", "emergency_alert", {
      dedupeKey: "emergency_alert:bc_plan:usr_nodev",
      recipientUserId: "usr_nodev",
      title: "Lightning",
      body: "Training is paused",
      createdAt: AT,
      data: { broadcastId: "bc_plan", requiresAck: true },
    });
    const now = new Date(AT);
    const plan = (pushPermitted: boolean, sms: boolean) =>
      Object.fromEntries(
        shouldDeliver(intent, defaultPreference("usr_nodev"), now, {
          pushPermitted,
          channelAvailable: { sms },
        }).decisions.map((d) => [d.channel, `${d.action}:${d.reason}`]),
      );
    // No device, academy with SMS: push is skipped with the reason `recordNoDevicePushes` writes the
    // "no registered device" row for, and the inbox, the email and the SMS all go now.
    expect(plan(false, true)).toMatchObject({
      in_app: "send:enabled",
      push: "skip:no_push_permission",
      email: "send:enabled",
      sms: "send:enabled",
    });
    // No device, academy without SMS (the fixture above): the inbox and the email still go.
    expect(plan(false, false)).toMatchObject({
      in_app: "send:enabled",
      push: "skip:no_push_permission",
      email: "send:enabled",
      sms: "skip:channel_unavailable",
    });
    // A live device: push goes and SMS stays the fallback only, so no skipped push row is due.
    expect(plan(true, true)).toMatchObject({
      in_app: "send:enabled",
      push: "send:enabled",
      email: "send:enabled",
      sms: "skip:push_available",
    });
  });

  it("a sandbox academy: staff get every channel, a family member only the inbox, on both paths", async () => {
    const fa = await sandboxFixture(sbA);
    const fb = await sandboxFixture(sbB);
    const run = await both(sbA, sbB, fa.intents, fb.intents);
    expect(run.sent).toEqual({ delivered: fa.intents.length, duplicates: 0 });
    expect(run.rowsA.notifications).toEqual(run.rowsB.notifications);
    expect(run.rowsA.deliveries).toEqual(run.rowsB.deliveries);
    for (const rows of [run.rowsA, run.rowsB]) {
      // Both people have the alert in the inbox; the family member's alert is the inbox only.
      assertAlertsVisible(rows, ["sbStaff", "sbFamily"], "emergency_alert:bc_cmp_sb:<");
      const familyChannels = rows.deliveries
        .filter((d) => d.recipient === "sbFamily")
        .map((d) => d.channel);
      expect(new Set(familyChannels)).toEqual(new Set(["in_app"]));
      const staffChannels = rows.deliveries
        .filter((d) => d.recipient === "sbStaff" && String(d.notification).startsWith("emergency"))
        .map((d) => d.channel);
      expect(staffChannels).toContain("push");
    }
  }, 240_000);
});
