import { isSmsProvider, type AccountModel, type SmsProviderId } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { settings } from "~encore/clients";

import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";
import { fakeProvidersSelected } from "../../lib/fakes";
import { previewSmsCredentials } from "./providers/preview-sms";
import { getOrm } from "./orm";
import type { SmsCredentials } from "./providers/sms";
import { smsCredentialKey } from "./settings-definitions";

/*
 * SMS provider configuration per academy and the credentials each send uses.
 *
 * Application secrets — names only; a human sets each value per environment with
 * `encore secret set --type <local|dev|prod> <Name>`; never in a file, test, log or chat:
 *
 *   ProviderCredentialKey   keyring `<kid>:<base64 32 bytes>[,…]` that sealed BYO credentials before
 *                           the Settings Service held them; read only to move those rows
 *   UnifonicAppSid          Academorix's managed Unifonic account (the "managed" model)
 *   UnifonicWebhookSecret   the shared secret on the managed account's delivery-report callback
 *   TwilioAccountSid        Academorix's managed Twilio account
 *   TwilioAuthToken         its auth token (also verifies Twilio's webhook signatures)
 *
 * Local / test: BYO credentials use the development keyring; managed accounts are simply
 * "not configured" until a human sets the secrets. Tests need none of them.
 */

const credentialKey = secret("ProviderCredentialKey");
const unifonicAppSid = secret("UnifonicAppSid");
const unifonicWebhookSecret = secret("UnifonicWebhookSecret");
const twilioAccountSid = secret("TwilioAccountSid");
const twilioAuthToken = secret("TwilioAuthToken");

function read(s: () => string): string | undefined {
  try {
    const v = s();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}

const devKeyAllowed = () => {
  const env = appMeta().environment;
  return env.cloud === "local" || env.type === "test" || fakeProvidersSelected(env);
};

let ring: Keyring | null = null;
function keyring(): Keyring {
  ring ??= keyringFrom({
    value: read(credentialKey),
    allowDevKey: devKeyAllowed(),
    name: "ProviderCredentialKey",
  });
  return ring;
}

/** Academorix's own provider account for the managed model, or null when not configured here. */
export function managedCredentials(provider: SmsProviderId): SmsCredentials | null {
  // A PR preview always uses the fixed test account (docs/plans/provider-fakes.md): nothing real.
  if (fakeProvidersSelected()) return previewSmsCredentials(provider);
  if (provider === "unifonic") {
    const appSid = read(unifonicAppSid);
    return appSid ? { appSid, webhookSecret: read(unifonicWebhookSecret) ?? "" } : null;
  }
  const accountSid = read(twilioAccountSid);
  const authToken = read(twilioAuthToken);
  return accountSid && authToken ? { accountSid, authToken } : null;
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

// --- BYO credentials: `secret` keys of the Settings Service (spec 049, task 9) ----------------------
//
// One `notifications.smsCredentials.<provider>` secret per provider (settings-definitions.ts):
// the JSON of the provider's credential fields, write-only, sealed under the academy's data key
// by the Settings Service. Plaintext stays in memory inside send / verify / webhook paths and is
// never returned, logged or put in an event. A credential saved before the move sits in
// `provider_credentials` (AES-256-GCM under ProviderCredentialKey); it is moved on first use:
// opened here, written to the Settings Service without overwriting a newer value, then deleted.

const aad = (tenantId: string, provider: string) => `${tenantId}:sms:${provider}`;
const CALLER = "notifications";

async function moveLegacyCredential(
  em: EntityManager,
  tenantId: string,
  provider: SmsProviderId,
): Promise<void> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const [row] = await em.execute<{ key_id: string; ciphertext: string; set_by: string | null }[]>(
    `SELECT key_id, ciphertext, set_by::text AS set_by FROM provider_credentials
      WHERE tenant_id = ?::uuid AND provider = ?`,
    [tenantUuid, provider],
  );
  if (!row) return;
  const plaintext = keyring().open(
    { keyId: row.key_id, blob: row.ciphertext },
    aad(tenantId, provider),
  );
  await settings.writeTenantSecret({
    caller: CALLER,
    tenantId,
    key: smsCredentialKey(provider),
    value: plaintext,
    actor: row.set_by ? toPublicId("user", row.set_by) : "system:notifications-move",
    overwrite: false,
  });
  // Its own committed step: the secret is already stored in settings, so a rollback of the
  // caller's transaction must not bring the row back.
  await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
    own.execute(`DELETE FROM provider_credentials WHERE tenant_id = ?::uuid AND provider = ?`, [
      tenantUuid,
      provider,
    ]),
  );
}

/** Store the academy's BYO credentials for `provider` (replacing any earlier ones), as `by`. */
export async function writeSecret(
  tenantId: string,
  provider: SmsProviderId,
  values: SmsCredentials,
  by: string,
): Promise<void> {
  await settings.writeTenantSecret({
    caller: CALLER,
    tenantId,
    key: smsCredentialKey(provider),
    value: JSON.stringify(values),
    actor: by,
    overwrite: true,
  });
}

/**
 * The academy's BYO credentials (null = none stored). Plaintext stays in memory inside send /
 * verify / webhook paths and is never returned, logged or put in an event.
 */
export async function readSecret(
  em: EntityManager,
  tenantId: string,
  provider: SmsProviderId,
): Promise<SmsCredentials | null> {
  await moveLegacyCredential(em, tenantId, provider);
  const { value } = await settings.readTenantSecret({
    caller: CALLER,
    tenantId,
    key: smsCredentialKey(provider),
  });
  return value ? (JSON.parse(value) as SmsCredentials) : null;
}

/**
 * The client-facing `{ set, setAt, setBy }` of the secret, for the signed-in member's own
 * academy (their AuthData travels with the call).
 */
export async function secretStatus(
  em: EntityManager,
  tenantId: string,
  provider: SmsProviderId,
): Promise<{ set: boolean; setAt: Date | null; setBy: string | null }> {
  await moveLegacyCredential(em, tenantId, provider);
  const entry = await settings.effectiveValue({
    key: smsCredentialKey(provider),
    scope: "tenant",
  });
  const s = entry.secret;
  return s?.set
    ? {
        set: true,
        setAt: s.setAt ? new Date(s.setAt) : null,
        setBy: s.setBy?.startsWith("usr_") ? s.setBy : null,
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
