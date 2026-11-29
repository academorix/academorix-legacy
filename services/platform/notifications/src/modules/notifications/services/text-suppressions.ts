import { createHmac } from "node:crypto";

import type { EntityManager } from "@mikro-orm/postgresql";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../../../../../lib/secrets";

/*
 * The SMS / WhatsApp suppression list (privacy ruling ACA-2203, the follow-up of ACA-1681).
 *
 * A STOP from a number is written here as the minimal entry the ruling allows, and nothing else:
 * an HMAC of the number (E.164), the channel, the academy and the opt-out time. No user, person,
 * delivery or plain hash is linked to it, so a member's erasure removes everything else about the
 * number and the entry stays: the number is never texted again by that academy on that channel.
 * Every SMS and WhatsApp send checks the list first (`textSuppressed`); only a new START from the
 * number removes the entry (`liftTextSuppression`).
 *
 * The HMAC key is `PhoneHashKey`, a keyring `<kid>:<value>[,<kid>:<value>…]` set by a human per
 * environment (32+ random characters each; the first entry writes, every entry matches, so a key
 * can be added without losing an entry). Until it is set, and always locally and in tests, the
 * development key writes; the development key also always matches, so the entries written before
 * the key was set keep holding. An unkeyed SHA-256 of a phone number is reversible by trying every
 * number; the key keeps the entry one-way for anyone with a database copy alone.
 */

const phoneHashKey = secret("PhoneHashKey");

const DEV_KEY = { kid: "dev", value: "academorix-local-phone-hash-key" } as const;

export type TextChannel = "sms" | "whatsapp";
type Key = { kid: string; value: string };

let ring: { raw: string | undefined; keys: Key[] } | null = null;

/** The keys, the writing key first; the development key is always last (and writes when unset). */
function keys(): Key[] {
  const raw = readAppSecret(phoneHashKey);
  if (ring && ring.raw === raw) return ring.keys;
  const configured: Key[] = [];
  for (const part of (raw ?? "").split(",")) {
    const at = part.indexOf(":");
    if (at <= 0) continue;
    const kid = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    // A short value is treated as unset (never a weak key).
    if (kid && kid !== DEV_KEY.kid && value.length >= 32) configured.push({ kid, value });
  }
  ring = { raw, keys: [...configured, DEV_KEY] };
  return ring.keys;
}

/**
 * The number as E.164 (`+` and digits): separators dropped, a `00` prefix read as `+`, and a bare
 * run of digits (as WhatsApp sends it) given its `+`. Anything else is returned trimmed as it is.
 */
export function e164(number: string): string {
  const n = number.replace(/[\s().-]/g, "");
  if (/^\+\d+$/.test(n)) return n;
  if (/^00\d+$/.test(n)) return `+${n.slice(2)}`;
  if (/^\d+$/.test(n)) return `+${n}`;
  return n;
}

/** A Postgres array literal of hex HMACs (bound as one value, as elsewhere in this service). */
const pgArray = (hmacs: string[]) => `{${hmacs.join(",")}}`;

const hmac = (key: Key, number: string) =>
  createHmac("sha256", key.value)
    .update(`text-suppression\n${e164(number)}`)
    .digest("hex");

/** Every HMAC the number may be listed under (one per key), and the one a new entry is written with. */
export function suppressionHmacs(number: string): {
  write: { kid: string; hmac: string };
  all: string[];
} {
  const ks = keys();
  const all = ks.map((k) => hmac(k, number));
  return { write: { kid: ks[0]!.kid, hmac: all[0]! }, all };
}

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

/** Inside withTenant: is the number on this academy's suppression list for the channel? */
export async function textSuppressed(
  em: EntityManager,
  channel: TextChannel,
  number: string,
): Promise<boolean> {
  const { all } = suppressionHmacs(number);
  const rows = await em.execute<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM text_suppressions
      WHERE tenant_id = ${TENANT} AND channel = ? AND number_hmac = ANY(?::text[])`,
    [channel, pgArray(all)],
  );
  return (rows[0]?.n ?? 0) > 0;
}

/**
 * Inside withTenant: a STOP from the number puts it on the list (the first opt-out time stays; a
 * repeat STOP changes nothing).
 */
export async function recordTextSuppression(
  em: EntityManager,
  channel: TextChannel,
  number: string,
  at: Date,
): Promise<void> {
  const { write, all } = suppressionHmacs(number);
  await em.execute(
    `INSERT INTO text_suppressions (tenant_id, channel, number_hmac, key_id, opted_out_at)
     SELECT t.tenant_id, ?, ?, ?, ?::timestamptz
       FROM (SELECT ${TENANT} AS tenant_id) t
      WHERE t.tenant_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM text_suppressions s
                         WHERE s.tenant_id = t.tenant_id AND s.channel = ?
                           AND s.number_hmac = ANY(?::text[]))
     ON CONFLICT (tenant_id, channel, number_hmac) DO NOTHING`,
    [channel, write.hmac, write.kid, at.toISOString(), channel, pgArray(all)],
  );
}

/** Inside withTenant: a START from the number takes it off the list (the only way off it). */
export async function liftTextSuppression(
  em: EntityManager,
  channel: TextChannel,
  number: string,
): Promise<number> {
  const { all } = suppressionHmacs(number);
  const rows = await em.execute<{ n: number }[]>(
    `WITH d AS (DELETE FROM text_suppressions
                 WHERE tenant_id = ${TENANT} AND channel = ? AND number_hmac = ANY(?::text[])
                 RETURNING 1)
     SELECT count(*)::int AS n FROM d`,
    [channel, pgArray(all)],
  );
  return rows[0]?.n ?? 0;
}
