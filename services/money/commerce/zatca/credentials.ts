import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";
import { certFacts, loadKey, type CertFacts } from "./crypto";
import type { Csid } from "./fatoora";

/*
 * An entity's ZATCA EGS credentials: the EC private key and the production CSID (certificate +
 * API secret). The key and the secret are sealed with AES-256-GCM under the keyring in the
 * application secret `ZatcaCredentialKey` (`<kid>:<base64 32 bytes>[,…]`, set by a human per
 * environment; local / test use the development keyring), stored as `<kid>:<blob>`. The
 * certificate is public. Nothing
 * here is ever returned to a client, logged or audited — views show stage, environment, expiry.
 */

const credentialKey = secret("ZatcaCredentialKey");

function readSecret(): string | undefined {
  try {
    return credentialKey() || undefined;
  } catch {
    return undefined;
  }
}

let ring: Keyring | null = null;
function keyring(): Keyring {
  const env = appMeta().environment;
  ring ??= keyringFrom({
    value: readSecret(),
    allowDevKey: env.cloud === "local" || env.type === "test",
    name: "ZatcaCredentialKey",
  });
  return ring;
}

const aad = (tenantUuid: string, entityUuid: string, field: string) =>
  `zatca:${tenantUuid}:${entityUuid}:${field}`;

export interface StoreCredentialsInput {
  environment: string;
  privateKeyPem: string;
  production: Csid;
  complianceRequestId: string;
  checks: { document: string; status: string }[];
  onboardedByUserId: string | null;
}

export async function storeCredentials(
  em: EntityManager,
  tenantUuid: string,
  entityId: string,
  c: StoreCredentialsInput,
): Promise<CertFacts> {
  const entityUuid = fromPublicId("entity", entityId);
  const k = keyring().seal(c.privateKeyPem, aad(tenantUuid, entityUuid, "key"));
  const s = keyring().seal(c.production.secret, aad(tenantUuid, entityUuid, "secret"));
  const facts = certFacts(Buffer.from(c.production.token, "base64").toString("ascii").trim());
  await em.execute(
    `INSERT INTO zatca_credentials
       (tenant_id, entity_id, environment, private_key, certificate, csid_token, csid_secret,
        compliance_request_id, compliance_checks, issued_at, expires_at, onboarded_by)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, now(), ?, ?)
     ON CONFLICT (tenant_id, entity_id) DO UPDATE SET
       environment = EXCLUDED.environment,
       private_key = EXCLUDED.private_key, certificate = EXCLUDED.certificate,
       csid_token = EXCLUDED.csid_token, csid_secret = EXCLUDED.csid_secret,
       compliance_request_id = EXCLUDED.compliance_request_id,
       compliance_checks = EXCLUDED.compliance_checks, issued_at = now(),
       expires_at = EXCLUDED.expires_at, onboarded_by = EXCLUDED.onboarded_by`,
    [
      entityUuid,
      c.environment,
      `${k.keyId}:${k.blob}`,
      facts.certB64,
      c.production.token,
      `${s.keyId}:${s.blob}`,
      c.complianceRequestId,
      JSON.stringify(c.checks),
      facts.notAfter.toISOString(),
      c.onboardedByUserId ? fromPublicId("user", c.onboardedByUserId) : null,
    ],
  );
  return facts;
}

export interface EgsCredentials {
  environment: string;
  key: ReturnType<typeof loadKey>;
  cert: CertFacts;
  csid: Csid;
}

export interface CredentialsSummary {
  environment: string;
  issuedAt: string;
  expiresAt: string;
  checks: { document: string; status: string }[];
}

interface Row {
  environment: string;
  private_key: string;
  certificate: string;
  csid_token: string;
  csid_secret: string;
  compliance_checks: { document: string; status: string }[];
  issued_at: Date;
  expires_at: Date;
}

async function row(em: EntityManager, entityId: string): Promise<Row | null> {
  const rows = await em.execute<Row[]>(
    `SELECT environment, private_key, certificate, csid_token, csid_secret, compliance_checks,
            issued_at, expires_at
       FROM zatca_credentials
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND entity_id = ?`,
    [fromPublicId("entity", entityId)],
  );
  return rows[0] ?? null;
}

const unseal = (v: string, a: string) => {
  const i = v.indexOf(":");
  return keyring().open({ keyId: v.slice(0, i), blob: v.slice(i + 1) }, a);
};

/** The entity's live credentials for the current environment, or null (not onboarded). */
export async function loadCredentials(
  em: EntityManager,
  tenantUuid: string,
  entityId: string,
  environment: string,
): Promise<EgsCredentials | null> {
  const r = await row(em, entityId);
  if (!r || r.environment !== environment) return null;
  const entityUuid = fromPublicId("entity", entityId);
  return {
    environment: r.environment,
    key: loadKey(unseal(r.private_key, aad(tenantUuid, entityUuid, "key"))),
    cert: certFacts(r.certificate),
    csid: {
      token: r.csid_token,
      secret: unseal(r.csid_secret, aad(tenantUuid, entityUuid, "secret")),
    },
  };
}

/** Stage / environment / expiry only — what the console shows. */
export async function credentialsSummary(
  em: EntityManager,
  entityId: string,
): Promise<CredentialsSummary | null> {
  const r = await row(em, entityId);
  return r
    ? {
        environment: r.environment,
        issuedAt: new Date(r.issued_at).toISOString(),
        expiresAt: new Date(r.expires_at).toISOString(),
        checks: r.compliance_checks,
      }
    : null;
}
