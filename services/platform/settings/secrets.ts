import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import type { EntityManager } from "@mikro-orm/postgresql";

import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";

/*
 * Tenant-provided secrets (spec 049, Requirement 5): a `secret` Setting Value is stored as
 * AES-256-GCM ciphertext under the academy's own data key; the data key is stored sealed by
 * the platform envelope keyring `SettingsEnvelopeKey` (an application secret: the value is set
 * by a human with `encore secret set`, never in a file). Plaintext leaves this service only
 * through `internal.ts` `readSecret`, to the module that declared the key.
 *
 * Local / test: an unset envelope secret falls back to the obviously non-secret development
 * key of `lib/token-crypto.ts`; anywhere else an unset secret refuses to seal or open.
 */

const envelopeKey = secret("SettingsEnvelopeKey");

function read(s: () => string): string | undefined {
  try {
    return s() || undefined;
  } catch {
    return undefined;
  }
}

function isLocal(): boolean {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test";
}

let kek: Keyring | null = null;
function envelope(): Keyring {
  kek ??= keyringFrom({
    value: read(envelopeKey),
    allowDevKey: isLocal(),
    name: "SettingsEnvelopeKey",
  });
  return kek;
}

/**
 * The academy's data key as a one-entry keyring (created on first use). Inside withTenant, and
 * every query also names the tenant explicitly (both layers: RLS + an application predicate).
 */
async function dataKey(em: EntityManager, tenantId: string): Promise<Keyring> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const aad = `settings-dek:${tenantUuid}`;
  const [row] = await em.execute<{ wrapped_key: string; kek_id: string }[]>(
    `SELECT wrapped_key, kek_id FROM tenant_data_keys WHERE tenant_id = ?::uuid`,
    [tenantUuid],
  );
  let raw: string;
  if (row) {
    raw = envelope().open({ keyId: row.kek_id, blob: row.wrapped_key }, aad);
  } else {
    raw = randomBytes(32).toString("base64");
    const sealed = envelope().seal(raw, aad);
    await em.execute(
      `INSERT INTO tenant_data_keys (tenant_id, wrapped_key, kek_id, created_at)
       VALUES (?::uuid, ?, ?, now()) ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantUuid, sealed.blob, sealed.keyId],
    );
    const [winner] = await em.execute<{ wrapped_key: string; kek_id: string }[]>(
      `SELECT wrapped_key, kek_id FROM tenant_data_keys WHERE tenant_id = ?::uuid`,
      [tenantUuid],
    );
    raw = envelope().open({ keyId: winner!.kek_id, blob: winner!.wrapped_key }, aad);
  }
  return keyringFrom({ value: `dek:${raw}`, allowDevKey: false, name: "settings data key" });
}

/** Ciphertext for `plaintext` of `key` in the caller's academy. */
export async function sealSecret(
  em: EntityManager,
  tenantId: string,
  key: string,
  plaintext: string,
): Promise<string> {
  const ring = await dataKey(em, tenantId);
  return ring.seal(plaintext, `${fromPublicId("tenant", tenantId)}:${key}`).blob;
}

/** Plaintext of a stored ciphertext (internal reads only). */
export async function openSecret(
  em: EntityManager,
  tenantId: string,
  key: string,
  ciphertext: string,
): Promise<string> {
  const ring = await dataKey(em, tenantId);
  return ring.open(
    { keyId: "dek", blob: ciphertext },
    `${fromPublicId("tenant", tenantId)}:${key}`,
  );
}
