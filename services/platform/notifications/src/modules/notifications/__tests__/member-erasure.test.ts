import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { linkContact } from "../services/contact-members.service";
import { onAccountErased } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import type * as AuditPublish from "../functions/audit-publish.function";

/*
 * Account erased: the member's push device tokens and marketing-consent read model are deleted,
 * the SMS / WhatsApp contact rows without a STOP (an SMS row after START, a WhatsApp window) of
 * the numbers only they were texted at are deleted on either channel (found through their
 * deliveries and their `contact_members` links), their links go, their unsent deliveries are
 * cancelled, and the number hash and provider message id on their deliveries are cleared, in every
 * academy; every STOP, the delivery rows, the inbox, other users' rows, a number unrelated to them
 * and a number shared with another member (by a delivery or a link) stay; a redelivery changes
 * nothing; anything written for them afterwards keeps no hash, provider id or link (ACA-2211).
 *
 * ACA-1681: a STOP on a number shared with a member whose deliveries carry no hash (the STOP
 * skipped them before the hash was recorded, or they were never texted) is not the erased
 * member's alone and must survive, or that member is texted after STOP.
 */
// The audit each academy's erasure publishes is captured (and still published).
const audits: { action: string; dedupeKey?: string; target: unknown; changes?: unknown[] }[] = [];
vi.mock("../functions/audit-publish.function", async (orig) => {
  const m = await orig<typeof AuditPublish>();
  return {
    ...m,
    recordSystemAudit: vi.fn(async (...args: Parameters<typeof m.recordSystemAudit>) => {
      audits.push(args[2]);
      await m.recordSystemAudit(...args);
    }),
  };
});
const tA = newPublicId("tenant");
const tB = newPublicId("tenant");
const erased = newPublicId("user");
const other = newPublicId("user");
const tag = Math.random().toString(36).slice(2, 8);

const q = async <T>(tenant: string, sql: string, p: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: tenant }, (em) => em.execute<T[]>(sql, p));
const u = (id: string) => fromPublicId("user", id);

async function seed(tenant: string) {
  const t = fromPublicId("tenant", tenant);
  const orm = await getOrm();
  await orm.em
    .fork()
    .getConnection()
    .execute(
      `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?::uuid, now()) ON CONFLICT DO NOTHING`,
      [t],
    );
  for (const id of [erased, other]) {
    const ntf = fromPublicId("notification", newPublicId("notification"));
    await q(
      tenant,
      `INSERT INTO push_devices (id, tenant_id, user_id, platform, token, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'ios', ?, now())`,
      [
        fromPublicId("pushDevice", newPublicId("pushDevice")),
        t,
        u(id),
        `ExponentPushToken[sentinel-${tag}-${id}-never-printed]`,
      ],
    );
    await q(
      tenant,
      `INSERT INTO marketing_consents (tenant_id, user_id, channel, value, at) VALUES (?::uuid, ?::uuid, 'sms', 'opt_in', now())`,
      [t, u(id)],
    );
    await q(
      tenant,
      `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'general', 'x', 'Title', 'Body', '{}', '[]', false, true, ?, now())`,
      [ntf, t, u(id), `d-${tag}-${id}`],
    );
    await q(
      tenant,
      `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at, to_hash, provider_ref)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'sms', 'instant', 'sent', '[]', now(), now(), now(), 'a1b2c3', ?)`,
      [fromPublicId("delivery", newPublicId("delivery")), t, ntf, u(id), `SMref-${tag}-${id}`],
    );
  }
  // The erased member's own numbers: one texted by SMS, one by WhatsApp; the other member's own.
  // Then the ACA-1681 shape: a number both members share, with a STOP (SMS, and one on WhatsApp),
  // where only the erased member's delivery carries the hash and the other's carries none.
  const own: [string, string, string | null][] = [
    [erased, "sms", "e-sms"],
    [erased, "whatsapp", "e-wa"],
    [other, "sms", "o-sms"],
    [erased, "sms", "shared-stop"],
    [other, "sms", null],
    [erased, "whatsapp", "shared-wa-stop"],
    [other, "whatsapp", null],
    // ACA-2211: cross-channel numbers (an SMS number's WhatsApp window, a WhatsApp number's SMS
    // row after START) and a number the other member holds only through a link.
    [erased, "sms", "e-sms-x"],
    [erased, "whatsapp", "e-wa-x"],
    [erased, "whatsapp", "shared-link"],
  ];
  for (const [id, channel, hash] of own) {
    const ntf = fromPublicId("notification", newPublicId("notification"));
    await q(
      tenant,
      `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'general', 'x', 'Title', 'Body', '{}', '[]', false, true, ?, now())`,
      [ntf, t, u(id), `d-${tag}-${id}-${channel}-${hash ?? "none"}`],
    );
    await q(
      tenant,
      `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at, to_hash)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, 'instant', 'sent', '[]', now(), now(), now(), ?)`,
      [fromPublicId("delivery", newPublicId("delivery")), t, ntf, u(id), channel, hash],
    );
  }
  // Not yet sent: cancelled by the erasure (the queued-delivery race, ACA-2211).
  const queued = fromPublicId("notification", newPublicId("notification"));
  await q(
    tenant,
    `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, 'general', 'x', 'Title', 'Body', '{}', '[]', false, true, ?, now())`,
    [queued, t, u(erased), `d-${tag}-${erased}-queued`],
  );
  await q(
    tenant,
    `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'sms', 'deferred', 'queued', '[]', now() + interval '1 day', now(), now())`,
    [fromPublicId("delivery", newPublicId("delivery")), t, queued, u(erased)],
  );
  // Links with no delivery behind them: the erased member's test send (goes with its window), the
  // other member's link to a number the erased member was also texted at (its window stays).
  for (const [id, hash] of [
    [erased, "e-link"],
    [other, "shared-link"],
  ] as const)
    await q(
      tenant,
      `INSERT INTO contact_members (tenant_id, channel, to_hash, user_id) VALUES (?::uuid, 'whatsapp', ?, ?::uuid)`,
      [t, hash, u(id)],
    );
  // SMS rows: the erased member's SMS number after a START (no STOP: goes); STOPs on the erased
  // member's WhatsApp number, the number both were texted at, the other member's own, one tied to
  // no delivery and the shared number only the erased member's delivery shows (all stay).
  const smsRows: [string, boolean][] = [
    ["e-sms", false],
    ["e-wa", true],
    ["a1b2c3", true],
    ["o-sms", true],
    ["nobody", true],
    ["shared-stop", true],
    // ACA-2211: a number nobody here was texted at, without a STOP (stays: proves the IN clause),
    // and the erased member's WhatsApp number after a START on SMS (goes: cross-channel).
    ["unrelated", false],
    ["e-wa-x", false],
  ];
  for (const [hash, stop] of smsRows)
    await q(
      tenant,
      `INSERT INTO sms_contacts (tenant_id, to_hash, opted_out_at)
       VALUES (?::uuid, ?, CASE WHEN ?::boolean THEN now() END)`,
      [t, hash, stop],
    );
  // WhatsApp rows: the erased member's window (goes), the shared number's window (stays: the
  // other member was texted at it), a STOP on the erased member's own SMS number and on the
  // shared number only the erased member's delivery shows (both stay).
  const waRows: [string, boolean][] = [
    ["e-wa", false],
    ["a1b2c3", false],
    ["e-sms", true],
    ["shared-wa-stop", true],
    // ACA-2211: unrelated (stays), the erased member's SMS number's window (goes: cross-channel),
    // their test send's window (goes: link only), the window of a number the other member holds
    // by a link (stays).
    ["unrelated", false],
    ["e-sms-x", false],
    ["e-link", false],
    ["shared-link", false],
  ];
  for (const [hash, stop] of waRows)
    await q(
      tenant,
      `INSERT INTO whatsapp_contacts (tenant_id, to_hash, last_outbound_at, opted_out_at)
       VALUES (?::uuid, ?, now(), CASE WHEN ?::boolean THEN now() END)`,
      [t, hash, stop],
    );
}

const hashes = async (tenant: string, table: string) =>
  (await q<{ to_hash: string }>(tenant, `SELECT to_hash FROM ${table}`))
    .map((r) => r.to_hash)
    .sort();
const contactRows = async (tenant: string) => ({
  sms: await hashes(tenant, "sms_contacts"),
  whatsapp: await hashes(tenant, "whatsapp_contacts"),
  links: await hashes(tenant, "contact_members"),
});

const state = (tenant: string) =>
  q<{
    devices: number;
    consents: number;
    hashed: number;
    refs: number;
    pending: number;
    cancelled: number;
    deliveries: number;
    inbox: number;
  }>(
    tenant,
    `SELECT (SELECT count(*) FROM push_devices WHERE user_id = ?::uuid)::int AS devices,
            (SELECT count(*) FROM marketing_consents WHERE user_id = ?::uuid)::int AS consents,
            (SELECT count(*) FROM deliveries WHERE recipient_user_id = ?::uuid AND to_hash IS NOT NULL)::int AS hashed,
            (SELECT count(*) FROM deliveries WHERE recipient_user_id = ?::uuid AND provider_ref IS NOT NULL)::int AS refs,
            (SELECT count(*) FROM deliveries WHERE recipient_user_id = ?::uuid AND status = 'queued')::int AS pending,
            (SELECT count(*) FROM deliveries WHERE recipient_user_id = ?::uuid AND status = 'skipped'
                AND last_error = 'recipient erased')::int AS cancelled,
            (SELECT count(*) FROM deliveries WHERE recipient_user_id = ?::uuid)::int AS deliveries,
            (SELECT count(*) FROM notifications WHERE recipient_user_id = ?::uuid)::int AS inbox`,
    Array.from({ length: 8 }, () => u(erased)),
  ).then((r) => r[0]!);
const otherState = (tenant: string) =>
  q(tenant, `SELECT token FROM push_devices WHERE user_id = ?::uuid`, [u(other)]).then(
    async (d) => ({
      d,
      c: await q(tenant, `SELECT * FROM marketing_consents WHERE user_id = ?::uuid`, [u(other)]),
      h: await q(
        tenant,
        `SELECT to_hash, provider_ref, status FROM deliveries WHERE recipient_user_id = ?::uuid ORDER BY to_hash`,
        [u(other)],
      ),
      l: await q(tenant, `SELECT to_hash FROM contact_members WHERE user_id = ?::uuid`, [u(other)]),
    }),
  );

beforeAll(async () => {
  await seed(tA);
  await seed(tB);
});

describe("notifications: account erased", () => {
  it("deletes tokens and consent copies, clears number hashes, keeps the rest", async () => {
    const otherBefore = { A: await otherState(tA), B: await otherState(tB) };
    expect(await state(tA)).toEqual({
      devices: 1,
      consents: 1,
      hashed: 8,
      refs: 1,
      pending: 1,
      cancelled: 0,
      deliveries: 9,
      inbox: 9,
    });
    expect(await contactRows(tA)).toEqual({
      sms: ["a1b2c3", "e-sms", "e-wa", "e-wa-x", "nobody", "o-sms", "shared-stop", "unrelated"],
      whatsapp: [
        "a1b2c3",
        "e-link",
        "e-sms",
        "e-sms-x",
        "e-wa",
        "shared-link",
        "shared-wa-stop",
        "unrelated",
      ],
      links: ["e-link", "shared-link"],
    });
    expect(await onAccountErased({ version: 1, userId: erased })).toEqual({
      devices: 2,
      consents: 2,
      hashes: 16,
      providerRefs: 2,
      cancelled: 2,
      smsContacts: 4,
      whatsappContacts: 6,
      // ACA-2203: the two unlisted WhatsApp STOPs of the member's numbers ("e-sms",
      // "shared-wa-stop") stay, their window cleared, in each academy.
      stopWindowsCleared: 4,
      contactLinks: 2,
    });
    for (const t of [tA, tB]) {
      expect(await state(t)).toEqual({
        devices: 0,
        consents: 0,
        hashed: 0,
        refs: 0,
        pending: 0,
        cancelled: 1,
        deliveries: 9,
        inbox: 9,
      });
      // Only the erased member's own rows without a STOP go, on either channel and through a
      // link; every STOP, the shared windows (by delivery or by link), the unrelated number and
      // the others stay (ACA-1681: "shared-stop" / "shared-wa-stop" survive although only the
      // erased member's delivery carries their hash).
      expect(await contactRows(t)).toEqual({
        sms: ["a1b2c3", "e-wa", "nobody", "o-sms", "shared-stop", "unrelated"],
        whatsapp: ["a1b2c3", "e-sms", "shared-link", "shared-wa-stop", "unrelated"],
        links: ["shared-link"],
      });
    }
    expect({ A: await otherState(tA), B: await otherState(tB) }).toEqual(otherBefore);
    expect((await otherState(tA)).d).toHaveLength(1);
  });

  it("a redelivery changes nothing", async () => {
    const out = await onAccountErased({ version: 1, userId: erased });
    expect(out).toEqual({
      devices: 0,
      consents: 0,
      hashes: 0,
      providerRefs: 0,
      cancelled: 0,
      smsContacts: 0,
      whatsappContacts: 0,
      stopWindowsCleared: 0,
      contactLinks: 0,
    });
  });

  it("one audit event per academy: the user id and counts, never a token or hash", () => {
    const mine = audits.filter((a) => a.action === "notifications_member.erased");
    expect(mine.map((a) => a.dedupeKey).sort()).toEqual(
      [`notifications.erased:${tA}:${erased}`, `notifications.erased:${tB}:${erased}`].sort(),
    );
    for (const a of mine) {
      expect(a.target).toEqual({ type: "user", id: erased, label: null });
      expect(a.changes).toEqual([
        { field: "pushDevicesDeleted", after: 1, class: "internal" },
        { field: "marketingConsentCopiesDeleted", after: 1, class: "internal" },
        { field: "deliveryHashesCleared", after: 8, class: "internal" },
        { field: "smsContactsDeleted", after: 2, class: "internal" },
        { field: "whatsappContactsDeleted", after: 3, class: "internal" },
        { field: "stopWindowsCleared", after: 2, class: "internal" },
        { field: "deliveryProviderRefsCleared", after: 1, class: "internal" },
        { field: "deliveriesCancelled", after: 1, class: "internal" },
        { field: "contactLinksDeleted", after: 1, class: "internal" },
      ]);
      expect(JSON.stringify(a)).not.toMatch(
        /sentinel|Exponent|a1b2c3|e-sms|e-wa|e-link|shared-|unrelated|SMref/,
      );
    }
  });

  it("ACA-2211: a send that commits after the erasure keeps no hash, provider id or link", async () => {
    const t = fromPublicId("tenant", tA);
    // A send in flight writes its outcome after the erasure committed.
    await q(
      tA,
      `UPDATE deliveries SET to_hash = 'late-hash', provider_ref = 'SMlate'
        WHERE recipient_user_id = ?::uuid AND channel = 'sms'`,
      [u(erased)],
    );
    // A delivery created for the member afterwards (an intent already on its way).
    const ntf = fromPublicId("notification", newPublicId("notification"));
    await q(
      tA,
      `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'general', 'x', 'Title', 'Body', '{}', '[]', false, true, ?, now())`,
      [ntf, t, u(erased), `d-${tag}-${erased}-late`],
    );
    await q(
      tA,
      `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at, to_hash, provider_ref)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'whatsapp', 'instant', 'sent', '[]', now(), now(), now(), 'late-wa', 'wamid.late')`,
      [fromPublicId("delivery", newPublicId("delivery")), t, ntf, u(erased)],
    );
    await withTenant(await getOrm(), { tenantID: tA }, (em) =>
      linkContact(em, "whatsapp", "late-wa", erased),
    );
    const s = await state(tA);
    expect({ hashed: s.hashed, refs: s.refs }).toEqual({ hashed: 0, refs: 0 });
    expect((await contactRows(tA)).links).toEqual(["shared-link"]);
    // The other member's rows are written as before.
    await withTenant(await getOrm(), { tenantID: tA }, (em) =>
      linkContact(em, "whatsapp", "late-other", other),
    );
    expect((await contactRows(tA)).links).toEqual(["late-other", "shared-link"]);
    // And the erased member is marked in every academy.
    for (const tenant of [tA, tB])
      expect(
        await q(tenant, `SELECT 1 FROM erased_members WHERE user_id = ?::uuid`, [u(erased)]),
      ).toHaveLength(1);
  });
});
