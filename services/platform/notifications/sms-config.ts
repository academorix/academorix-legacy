import { isSmsProvider, type AccountModel, type SmsProviderId } from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { readAppSecret } from "../../lib/secrets";

import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";
import type { SmsCredentials } from "./providers/sms";

/*
 * SMS provider configuration per academy and the credentials each send uses.
 *
 * Application secrets — names only; a human sets each value per environment with
 * `encore secret set --type <local|dev|prod> <Name>`; never in a file, test, log or chat:
 *
 *   ProviderCredentialKey   keyring `<kid>:<base64 32 bytes>[,…]` that encrypts BYO credentials
 *                           (INTEGRATION(049): folded into SettingsEnvelopeKey when 049 lands)
 *   UnifonicAppSid          Academorix's managed Unifonic account (the "managed" model)
 *   UnifonicWebhookSecret   the shared secret on the managed account's delivery-report callback
 *   TwilioAccountSid        Academorix's managed Twilio account
 *   TwilioApiKeySid         restricted API key (Messaging → Messages: Create + Read) for its calls
 *   TwilioApiKeySecret      that key's secret
 *   TwilioAuthToken         its auth token — verifies Twilio's webhook signatures (and authenticates
 *                           calls only until the API key is set)
 *
 * Local / test: BYO credentials use the development keyring; managed accounts are simply
 * "not configured" until a human sets the secrets. Tests need none of them.
 */

const credentialKey = secret("ProviderCredentialKey");
const unifonicAppSid = secret("UnifonicAppSid");
const unifonicWebhookSecret = secret("UnifonicWebhookSecret");
const twilioAccountSid = secret("TwilioAccountSid");
const twilioAuthToken = secret("TwilioAuthToken");
const twilioApiKeySid = secret("TwilioApiKeySid");
const twilioApiKeySecret = secret("TwilioApiKeySecret");

const devKeyAllowed = () => {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test";
};

let ring: Keyring | null = null;
function keyring(): Keyring {
  ring ??= keyringFrom({
    value: readAppSecret(credentialKey),
    allowDevKey: devKeyAllowed(),
    name: "ProviderCredentialKey",
  });
  return ring;
}

/** Academorix's own provider account for the managed model, or null when not configured here. */
export function managedCredentials(provider: SmsProviderId): SmsCredentials | null {
  if (provider === "unifonic") {
    const appSid = readAppSecret(unifonicAppSid);
    return appSid ? { appSid, webhookSecret: readAppSecret(unifonicWebhookSecret) ?? "" } : null;
  }
  const accountSid = readAppSecret(twilioAccountSid);
  const authToken = readAppSecret(twilioAuthToken);
  if (!accountSid || !authToken) return null;
  const apiKeySid = readAppSecret(twilioApiKeySid);
  const apiKeySecret = readAppSecret(twilioApiKeySecret);
  return apiKeySid && apiKeySecret
    ? { accountSid, authToken, apiKeySid, apiKeySecret }
    : { accountSid, authToken };
}

export function managedAvailable(): Record<SmsProviderId, boolean> {
  return {
    unifonic: managedCredentials("unifonic") !== null,
    twilio: managedCredentials("twilio") !== null,
  };
}

export interface SmsConfig {
  provider: SmsProviderId;
  accountModel: AccountModel;
  sender: string;
  status: "unverified" | "verified" | "paused";
  pausedReason: string | null;
  verifiedAt: Date | null;
  version: number;
  updatedBy: string | null;
  updatedAt: Date;
}

interface ConfigRow {
  provider: string;
  account_model: string;
  sender: string;
  status: string;
  paused_reason: string | null;
  verified_at: Date | null;
  version: number;
  updated_by: string | null;
  updated_at: Date;
}

/** The academy's SMS config (inside `withTenant`), or null when never configured. */
export async function loadSmsConfig(em: EntityManager): Promise<SmsConfig | null> {
  const rows = await em.execute<ConfigRow[]>(
    `SELECT provider, account_model, sender, status, paused_reason, verified_at, version,
            updated_by::text AS updated_by, updated_at
       FROM provider_configs WHERE channel = 'sms' AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  const r = rows[0];
  if (!r || !isSmsProvider(r.provider)) return null;
  return {
    provider: r.provider,
    accountModel: r.account_model === "byo" ? "byo" : "managed",
    sender: r.sender,
    status: r.status as SmsConfig["status"],
    pausedReason: r.paused_reason,
    verifiedAt: r.verified_at ? new Date(r.verified_at) : null,
    version: r.version,
    updatedBy: r.updated_by ? toPublicId("user", r.updated_by) : null,
    updatedAt: new Date(r.updated_at),
  };
}

export async function setSmsStatus(
  em: EntityManager,
  status: SmsConfig["status"],
  reason: string | null,
): Promise<void> {
  await em.execute(
    `UPDATE provider_configs
        SET status = ?, paused_reason = ?, verified_at = CASE WHEN ? = 'verified' THEN now() ELSE verified_at END,
            version = version + 1, updated_at = now()
      WHERE channel = 'sms' AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [status, reason, status],
  );
}

// --- BYO credentials — INTEGRATION(049) ----------------------------------------------------------
//
// The settings service will own these as `secret`-sensitivity keys
// (`notifications.providers.sms.credentials`): `writeSecret` / `readSecret` (internal, caller
// allow-list) / `{ set, setAt, setBy }`. Until it lands, the same three operations run here
// over `provider_credentials`, under the names 049's design uses, so the merge swaps the bodies.

const aad = (tenantId: string, provider: string) => `${tenantId}:sms:${provider}`;

/** INTEGRATION(049): settings.writeSecret("notifications.providers.sms.credentials", …). */
export async function writeSecret(
  em: EntityManager,
  tenantId: string,
  provider: SmsProviderId,
  values: SmsCredentials,
  by: string | null,
): Promise<void> {
  const sealed = keyring().seal(JSON.stringify(values), aad(tenantId, provider));
  await em.execute(
    `INSERT INTO provider_credentials (tenant_id, provider, key_id, ciphertext, set_at, set_by)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, now(), ?)
     ON CONFLICT (tenant_id, provider) DO UPDATE
       SET key_id = EXCLUDED.key_id, ciphertext = EXCLUDED.ciphertext,
           set_at = EXCLUDED.set_at, set_by = EXCLUDED.set_by`,
    [provider, sealed.keyId, sealed.blob, by ? fromPublicId("user", by) : null],
  );
}

/**
 * INTEGRATION(049): settings.readSecret(…). Plaintext stays in memory inside send / verify /
 * webhook paths and is never returned, logged or put in an event.
 */
export async function readSecret(
  em: EntityManager,
  tenantId: string,
  provider: SmsProviderId,
): Promise<SmsCredentials | null> {
  const rows = await em.execute<{ key_id: string; ciphertext: string }[]>(
    `SELECT key_id, ciphertext FROM provider_credentials WHERE provider = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [provider],
  );
  const r = rows[0];
  if (!r) return null;
  return JSON.parse(
    keyring().open({ keyId: r.key_id, blob: r.ciphertext }, aad(tenantId, provider)),
  ) as SmsCredentials;
}

/** INTEGRATION(049): the client-facing `{ set, setAt, setBy }` of a secret key. */
export async function secretStatus(
  em: EntityManager,
  provider: SmsProviderId,
): Promise<{ set: boolean; setAt: Date | null; setBy: string | null }> {
  const rows = await em.execute<{ set_at: Date; set_by: string | null }[]>(
    `SELECT set_at, set_by::text AS set_by FROM provider_credentials
      WHERE provider = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [provider],
  );
  const r = rows[0];
  return r
    ? {
        set: true,
        setAt: new Date(r.set_at),
        setBy: r.set_by ? toPublicId("user", r.set_by) : null,
      }
    : { set: false, setAt: null, setBy: null };
}

/** Credentials for the academy's configured model (null = none available). */
export async function credentialsFor(
  em: EntityManager,
  tenantId: string,
  cfg: Pick<SmsConfig, "provider" | "accountModel">,
): Promise<SmsCredentials | null> {
  if (cfg.accountModel === "managed") return managedCredentials(cfg.provider);
  return readSecret(em, tenantId, cfg.provider);
}
