import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import { onAccountErased } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import {
  e164,
  liftTextSuppression,
  recordTextSuppression,
  suppressionHmacs,
  textSuppressed,
} from "../services/text-suppressions.service";

/*
 * The SMS / WhatsApp suppression list (privacy ruling ACA-2203): a STOP is kept as an HMAC of the
 * E.164 number, the channel, the academy and the opt-out time, with no user or person link; every
 * text checks it first; only a START removes it; a member's erasure removes everything else about
 * the number (the listed STOP row too) and leaves the entry. One academy never sees, changes or
 * lifts another's entry (RLS).
 */
const tA = newPublicId("tenant");
const tB = newPublicId("tenant");
const erased = newPublicId("user");
const digits = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));

const inTenant = async <T>(tenant: string, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenant }, fn);

beforeAll(async () => {
  const conn = (await getOrm()).em.fork().getConnection();
  for (const t of [tA, tB])
    await conn.execute(
      `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?::uuid, now()) ON CONFLICT DO NOTHING`,
      [fromPublicId("tenant", t)],
    );
});

describe("text suppressions: the key and the number", () => {
  it("reads a number as E.164 whatever its spelling", () => {
    expect(e164("+971 50 111-3333")).toBe("+971501113333");
    expect(e164("00971501113333")).toBe("+971501113333");
    expect(e164("971501113333")).toBe("+971501113333");
    expect(e164("(050) 111.3333")).toBe("+0501113333");
  });

  it("stores a keyed HMAC, never the plain SHA-256 of the number; one entry per number", () => {
    const a = suppressionHmacs("+971 50 111 3333");
    expect(suppressionHmacs("00971501113333").all).toEqual(a.all);
    expect(suppressionHmacs("971501113333").all).toEqual(a.all);
    expect(a.write.kid).toBe("dev"); // no PhoneHashKey under encore test
    expect(a.write.hmac).toMatch(/^[0-9a-f]{64}$/);
    expect(a.all).not.toContain(sha256Hex("+971501113333"));
    expect(suppressionHmacs("+971501113334").write.hmac).not.toBe(a.write.hmac);
  });
});

describe("text suppressions: the list", () => {
  it("a STOP lists the number per academy and channel; only START lifts it; RLS keeps academies apart", async () => {
    const number = `+97150${digits()}`;
    const { all } = suppressionHmacs(number);
    const first = new Date("2026-11-20T10:00:00.000Z");
    await inTenant(tA, (em) => recordTextSuppression(em, "sms", number, first));
    // A repeat STOP keeps the first opt-out time.
    await inTenant(tA, (em) => recordTextSuppression(em, "sms", ` ${number} `, new Date()));
    expect(await inTenant(tA, (em) => textSuppressed(em, "sms", number))).toBe(true);
    expect(await inTenant(tA, (em) => textSuppressed(em, "whatsapp", number))).toBe(false);
    const rows = await inTenant(tA, (em) =>
      em.execute<{ opted_out_at: Date; key_id: string }[]>(
        `SELECT opted_out_at, key_id FROM text_suppressions WHERE number_hmac = ANY(?::text[])`,
        [`{${all.join(",")}}`],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(new Date(rows[0]!.opted_out_at).toISOString()).toBe(first.toISOString());
    expect(rows[0]!.key_id).toBe("dev");

    // The entry holds only the HMAC, the channel, the academy, the key id and the time.
    const cols = await inTenant(tA, (em) =>
      em.execute<{ column_name: string }[]>(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'text_suppressions'`,
      ),
    );
    expect(cols.map((c) => c.column_name).sort()).toEqual([
      "channel",
      "key_id",
      "number_hmac",
      "opted_out_at",
      "tenant_id",
    ]);

    // Academy B neither sees, changes, deletes nor lifts academy A's entry.
    expect(await inTenant(tB, (em) => textSuppressed(em, "sms", number))).toBe(false);
    const fromB = await inTenant(tB, async (em) => ({
      seen: await em.execute(`SELECT 1 FROM text_suppressions WHERE number_hmac = ANY(?::text[])`, [
        `{${all.join(",")}}`,
      ]),
      changed: await em.execute(
        `UPDATE text_suppressions SET opted_out_at = now() WHERE number_hmac = ANY(?::text[]) RETURNING 1`,
        [`{${all.join(",")}}`],
      ),
      deleted: await em.execute(
        `DELETE FROM text_suppressions WHERE number_hmac = ANY(?::text[]) RETURNING 1`,
        [`{${all.join(",")}}`],
      ),
      lifted: await liftTextSuppression(em, "sms", number),
    }));
    expect(fromB).toEqual({ seen: [], changed: [], deleted: [], lifted: 0 });
    // B cannot write an entry under A's id either.
    await expect(
      inTenant(tB, (em) =>
        em.execute(
          `INSERT INTO text_suppressions (tenant_id, channel, number_hmac, key_id, opted_out_at)
           VALUES (?::uuid, 'sms', ?, 'dev', now())`,
          [fromPublicId("tenant", tA), "f".repeat(64)],
        ),
      ),
    ).rejects.toThrow();
    expect(await inTenant(tA, (em) => textSuppressed(em, "sms", number))).toBe(true);

    // START from the number lifts it.
    expect(await inTenant(tA, (em) => liftTextSuppression(em, "sms", number))).toBe(1);
    expect(await inTenant(tA, (em) => textSuppressed(em, "sms", number))).toBe(false);
  });

  it("a member's erasure deletes their listed STOP rows and keeps the list entry; texts stay refused", async () => {
    const number = `+97155${digits()}`;
    const hash = sha256Hex(number);
    const t = fromPublicId("tenant", tA);
    const u = fromPublicId("user", erased);
    await inTenant(tA, async (em) => {
      for (const channel of ["sms", "whatsapp"] as const) {
        const ntf = fromPublicId("notification", newPublicId("notification"));
        await em.execute(
          `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, 'general', 'x', 'Title', 'Body', '{}', '[]', false, true, ?, now())`,
          [ntf, t, u, `aca-2203:${ntf}`],
        );
        await em.execute(
          `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at, to_hash)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, 'instant', 'sent', '[]', now(), now(), now(), ?)`,
          [fromPublicId("delivery", newPublicId("delivery")), t, ntf, u, channel, hash],
        );
        await recordTextSuppression(em, channel, number, new Date());
      }
      // The STOP webhooks write both: the listed STOP rows (as webhooks.ts / whatsapp.ts do).
      await em.execute(
        `INSERT INTO sms_contacts (tenant_id, to_hash, opted_out_at, suppression_listed) VALUES (?::uuid, ?, now(), true)`,
        [t, hash],
      );
      await em.execute(
        `INSERT INTO whatsapp_contacts (tenant_id, to_hash, last_outbound_at, last_inbound_at, opted_out_at, suppression_listed)
         VALUES (?::uuid, ?, now(), now(), now(), true)`,
        [t, hash],
      );
    });

    const out = await onAccountErased({ version: 1, userId: erased });
    expect(out).toMatchObject({ smsContacts: 1, whatsappContacts: 1, stopWindowsCleared: 0 });

    const left = await inTenant(tA, async (em) => ({
      sms: await em.execute(`SELECT 1 FROM sms_contacts WHERE to_hash = ?`, [hash]),
      whatsapp: await em.execute(`SELECT 1 FROM whatsapp_contacts WHERE to_hash = ?`, [hash]),
      hashed: await em.execute(`SELECT 1 FROM deliveries WHERE to_hash = ?`, [hash]),
      smsListed: await textSuppressed(em, "sms", number),
      whatsappListed: await textSuppressed(em, "whatsapp", number),
    }));
    expect(left).toEqual({
      sms: [],
      whatsapp: [],
      hashed: [],
      smsListed: true,
      whatsappListed: true,
    });

    // A redelivery leaves the list as it is.
    await onAccountErased({ version: 1, userId: erased });
    expect(await inTenant(tA, (em) => textSuppressed(em, "sms", number))).toBe(true);
  });
});
