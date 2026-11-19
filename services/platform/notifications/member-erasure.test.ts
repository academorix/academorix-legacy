import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { onAccountErased } from "./member-erasure";
import { getOrm } from "./orm";

/*
 * Account erased: the member's push device tokens and marketing-consent read model are deleted,
 * the SMS / WhatsApp contact rows (STOP, window) of the numbers only they were texted at are
 * deleted, and the number hash on their deliveries is cleared, in every academy; the delivery
 * rows, the inbox, other users' rows and a number shared with another member stay; a redelivery
 * changes nothing.
 */
// The audit each academy's erasure publishes is captured (and still published).
const audits: { action: string; dedupeKey?: string; target: unknown; changes?: unknown[] }[] = [];
vi.mock("./audit-publish", async (orig) => {
  const m = await orig<typeof import("./audit-publish")>();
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
      `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at, to_hash)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'sms', 'instant', 'sent', '[]', now(), now(), now(), 'a1b2c3')`,
      [fromPublicId("delivery", newPublicId("delivery")), t, ntf, u(id)],
    );
  }
  // The erased member's own numbers: one texted by SMS, one by WhatsApp; the other member's own.
  const own: [string, string, string][] = [
    [erased, "sms", "e-sms"],
    [erased, "whatsapp", "e-wa"],
    [other, "sms", "o-sms"],
  ];
  for (const [id, channel, hash] of own) {
    const ntf = fromPublicId("notification", newPublicId("notification"));
    await q(
      tenant,
      `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'general', 'x', 'Title', 'Body', '{}', '[]', false, true, ?, now())`,
      [ntf, t, u(id), `d-${tag}-${id}-${channel}`],
    );
    await q(
      tenant,
      `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at, to_hash)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, 'instant', 'sent', '[]', now(), now(), now(), ?)`,
      [fromPublicId("delivery", newPublicId("delivery")), t, ntf, u(id), channel, hash],
    );
  }
  // STOP rows: the erased member's two numbers (an SMS STOP from the WhatsApp number too), the
  // number both members were texted at, the other member's own, and one tied to no delivery.
  for (const hash of ["e-sms", "e-wa", "a1b2c3", "o-sms", "nobody"])
    await q(
      tenant,
      `INSERT INTO sms_contacts (tenant_id, to_hash, opted_out_at) VALUES (?::uuid, ?, now())`,
      [t, hash],
    );
  for (const hash of ["e-wa", "a1b2c3"])
    await q(
      tenant,
      `INSERT INTO whatsapp_contacts (tenant_id, to_hash, last_outbound_at, opted_out_at)
       VALUES (?::uuid, ?, now(), now())`,
      [t, hash],
    );
}

const contactRows = async (tenant: string) => ({
  sms: (
    await q<{ to_hash: string }>(tenant, `SELECT to_hash FROM sms_contacts ORDER BY to_hash`)
  ).map((r) => r.to_hash),
  whatsapp: (
    await q<{ to_hash: string }>(tenant, `SELECT to_hash FROM whatsapp_contacts ORDER BY to_hash`)
  ).map((r) => r.to_hash),
});

const state = (tenant: string) =>
  q<{ devices: number; consents: number; hashed: number; deliveries: number; inbox: number }>(
    tenant,
    `SELECT (SELECT count(*) FROM push_devices WHERE user_id = ?::uuid)::int AS devices,
            (SELECT count(*) FROM marketing_consents WHERE user_id = ?::uuid)::int AS consents,
            (SELECT count(*) FROM deliveries WHERE recipient_user_id = ?::uuid AND to_hash IS NOT NULL)::int AS hashed,
            (SELECT count(*) FROM deliveries WHERE recipient_user_id = ?::uuid)::int AS deliveries,
            (SELECT count(*) FROM notifications WHERE recipient_user_id = ?::uuid)::int AS inbox`,
    [u(erased), u(erased), u(erased), u(erased), u(erased)],
  ).then((r) => r[0]!);
const otherState = (tenant: string) =>
  q(tenant, `SELECT token FROM push_devices WHERE user_id = ?::uuid`, [u(other)]).then(
    async (d) => ({
      d,
      c: await q(tenant, `SELECT * FROM marketing_consents WHERE user_id = ?::uuid`, [u(other)]),
      h: await q(
        tenant,
        `SELECT to_hash FROM deliveries WHERE recipient_user_id = ?::uuid ORDER BY to_hash`,
        [u(other)],
      ),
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
      hashed: 3,
      deliveries: 3,
      inbox: 3,
    });
    expect(await contactRows(tA)).toEqual({
      sms: ["a1b2c3", "e-sms", "e-wa", "nobody", "o-sms"],
      whatsapp: ["a1b2c3", "e-wa"],
    });
    expect(await onAccountErased({ version: 1, userId: erased })).toEqual({
      devices: 2,
      consents: 2,
      hashes: 6,
      smsContacts: 4,
      whatsappContacts: 2,
    });
    for (const t of [tA, tB]) {
      expect(await state(t)).toEqual({
        devices: 0,
        consents: 0,
        hashed: 0,
        deliveries: 3,
        inbox: 3,
      });
      // Only the erased member's own numbers go; the shared one and the others stay.
      expect(await contactRows(t)).toEqual({
        sms: ["a1b2c3", "nobody", "o-sms"],
        whatsapp: ["a1b2c3"],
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
      smsContacts: 0,
      whatsappContacts: 0,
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
        { field: "deliveryHashesCleared", after: 3, class: "internal" },
        { field: "smsContactsDeleted", after: 2, class: "internal" },
        { field: "whatsappContactsDeleted", after: 1, class: "internal" },
      ]);
      expect(JSON.stringify(a)).not.toMatch(/sentinel|Exponent|a1b2c3|e-sms|e-wa/);
    }
  });
});
