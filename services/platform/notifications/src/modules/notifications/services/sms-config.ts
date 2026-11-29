import { isSmsProvider, type AccountModel, type SmsProviderId } from "@academorix/domain";
import { toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";
import { settings } from "~encore/clients";
import {
  assertFakesAllowed,
  fakeProviders,
  PREVIEW_ACCOUNTS,
  PREVIEW_SIGNING,
} from "../../../../../../lib/provider-mode";
import { readAppSecret } from "../../../../../../lib/secrets";

import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";
import type { SmsCredentials } from "../../providers/services/sms";
import { smsCredentialsKey } from "../functions/settings-definitions";

/*
 * SMS provider configuration per academy and the credentials each send uses.
 *
 * Application secrets — names only; a human sets each value per environment with
 * `encore secret set --type <local|dev|prod> <Name>`; never in a file, test, log or chat:
 *
 *   ProviderCredentialKey   keyring `<kid>:<base64 32 bytes>[,…]` that opened BYO credentials
 *                           stored before spec 049; now read only to move a former row into
 *                           settings (whose own SettingsEnvelopeKey seals them)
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

/**
 * A preview's fake managed accounts (services/lib/provider-mode.ts): sends are recorded
 * (providers/preview.ts) and delivery callbacks verify against the fixed preview values.
 */
const PREVIEW_MANAGED: Readonly<Record<SmsProviderId, SmsCredentials>> = {
  unifonic: {
    appSid: PREVIEW_ACCOUNTS.unifonicAppSid,
    webhookSecret: PREVIEW_SIGNING.unifonicWebhookSecret,
  },
  twilio: {
    accountSid: PREVIEW_ACCOUNTS.twilioAccountSid,
    authToken: PREVIEW_SIGNING.twilioAuthToken,
  },
};

let testManaged: SmsCredentials | null | undefined;
/**
 * Tests only: pretend Academorix's managed SMS account is configured here (its sends still go to
 * the test's fake fetch, `setProviderFetchForTests`). `undefined` restores the real secrets.
 */
export function setManagedSmsForTests(c: SmsCredentials | null | undefined) {
  if (c !== undefined) assertFakesAllowed("setManagedSmsForTests");
  testManaged = c;
}

/** Academorix's own provider account for the managed model, or null when not configured here. */
export function managedCredentials(provider: SmsProviderId): SmsCredentials | null {
  if (testManaged !== undefined) return testManaged;
  if (fakeProviders()) return PREVIEW_MANAGED[provider];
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

// --- BYO credentials — settings `secret` keys (spec 049) -----------------------------------------
//
// The academy's own credentials are the Setting Keys `notifications.providers.sms.<provider>
// .credentials` (./settings-definitions.ts): sealed by the settings service under the academy's
// data key, written as the member through `settings.putValue`, read in plaintext only by this
// module (`settings.moduleSecret`). An academy's former `provider_credentials` row is moved into
// its key on first use, then deleted; ProviderCredentialKey only opens rows not yet moved.
// shortcut: legacy rows move lazily; drop provider_credentials + ProviderCredentialKey once none remain.

const MODULE = "notifications";
const legacyAad = (tenantId: string, provider: string) => `${tenantId}:sms:${provider}`;
const ACTIVE_TENANT = `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

/** Move the academy's former `provider_credentials` row for `provider` into settings, then drop it. */
async function moveLegacy(
  em: EntityManager,
  tenantId: string,
  provider: SmsProviderId,
): Promise<void> {
  const rows = await em.execute<
    { key_id: string; ciphertext: string; set_at: Date; set_by: string | null }[]
  >(
    `SELECT key_id, ciphertext, set_at, set_by::text AS set_by FROM provider_credentials
      WHERE provider = ? AND ${ACTIVE_TENANT}`,
    [provider],
  );
  const r = rows[0];
  if (!r) return;
  // Never overwrites: a value already in settings is newer than this row.
  await settings.importModuleSecret({
    caller: MODULE,
    tenantId,
    key: smsCredentialsKey(provider),
    value: keyring().open({ keyId: r.key_id, blob: r.ciphertext }, legacyAad(tenantId, provider)),
    setAt: new Date(r.set_at).toISOString(),
    setBy: r.set_by ? toPublicId("user", r.set_by) : "system:048-move",
  });
  await em.execute(`DELETE FROM provider_credentials WHERE provider = ? AND ${ACTIVE_TENANT}`, [
    provider,
  ]);
}

/**
 * Store the academy's credentials for `provider` as the calling member (inside their request:
 * settings checks `settings.tenant.edit`, dedupes on the Idempotency-Key and audits it masked).
 */
export async function writeSecret(
  em: EntityManager,
  provider: SmsProviderId,
  values: SmsCredentials,
  idempotencyKey: string,
): Promise<void> {
  await settings.putValue({
    idempotencyKey,
    scope: "tenant",
    key: smsCredentialsKey(provider),
    value: JSON.stringify(values),
  });
  // A former row is superseded by the value just written.
  await em.execute(`DELETE FROM provider_credentials WHERE provider = ? AND ${ACTIVE_TENANT}`, [
    provider,
  ]);
}

/**
 * The academy's credentials for `provider`. Plaintext stays in memory inside send / verify /
 * webhook paths and is never returned, logged or put in an event.
 */
export async function readSecret(
  em: EntityManager,
  tenantId: string,
  provider: SmsProviderId,
): Promise<SmsCredentials | null> {
  await moveLegacy(em, tenantId, provider);
  const { value } = await settings.moduleSecret({
    caller: MODULE,
    tenantId,
    key: smsCredentialsKey(provider),
  });
  return value ? (JSON.parse(value) as SmsCredentials) : null;
}

/** The client-facing `{ set, setAt, setBy }` of the academy's credentials — never a value. */
export async function secretStatus(
  em: EntityManager,
  tenantId: string,
  provider: SmsProviderId,
): Promise<{ set: boolean; setAt: Date | null; setBy: string | null }> {
  await moveLegacy(em, tenantId, provider);
  const s = await settings.moduleSecretStatus({
    caller: MODULE,
    tenantId,
    key: smsCredentialsKey(provider),
  });
  return { set: s.set, setAt: s.setAt ? new Date(s.setAt) : null, setBy: s.setBy };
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
