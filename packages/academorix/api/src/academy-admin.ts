import type { Id } from "@academorix/domain";

/*
 * Settings controls that act on the academy as a whole (BL 3.1):
 *   - API keys (Settings → Integrations & API) — identity; the secret is in the create answer only
 *   - custom domains (Settings → Domains) — tenancy; DNS-verified
 *   - an athlete's data export for a data subject access request (Settings → Data & privacy) —
 *     people; audited as `record.exported`
 * The tenant is the session's, never a parameter.
 */

interface Idempotent {
  idempotencyKey: string;
}

export type ApiKeyAccess = "read" | "write";

export interface ApiKeyView {
  id: Id<"apiKey">;
  name: string;
  /** The key's first characters, to recognise it — never enough to use it. */
  prefix: string;
  access: ApiKeyAccess;
  createdAt: string;
  createdByName: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface ApiKeyList {
  keys: readonly ApiKeyView[];
  /** The caller may create and revoke keys (`settings.tenant.edit`). */
  canManage: boolean;
}

export interface CreatedApiKey {
  key: ApiKeyView;
  /** Shown once. Not stored anywhere — lose it and create a new key. */
  secret: string;
}

export type CustomDomainProblem = "txt_missing" | "txt_mismatch" | "not_routed";

export interface CustomDomainView {
  id: Id<"customDomain">;
  hostname: string;
  status: "pending" | "verified";
  /** The TXT record that proves ownership: its name and value. */
  txtName: string;
  txtValue: string;
  lastProblem: CustomDomainProblem | null;
  lastCheckedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  /** Added → DNS verified → Certificate issued → Live (ADR 0014 §7). */
  stage: CustomDomainStage;
  /** The records to add, each with what the last check found. */
  records: readonly CustomDomainRecord[];
  certificateIssuedAt: string | null;
  liveAt: string | null;
  /** Cloudflare's reason when the certificate is stuck. */
  certificateProblem: string | null;
}

export type CustomDomainStage = "added" | "dns_verified" | "certificate_issued" | "live";

export interface CustomDomainRecord {
  purpose: "ownership" | "routing";
  type: "TXT" | "CNAME";
  name: string;
  value: string;
  status: "pending" | "verified";
}

export interface CustomDomainList {
  domains: readonly CustomDomainView[];
  /** The CNAME target every custom domain points at. */
  target: string;
  canManage: boolean;
}

/** Everything people holds about one athlete (a JSON document for the person who asked). */
export interface AthleteDataExport {
  generatedAt: string;
  athlete: Record<string, unknown> & { id: string; firstName: string; lastName: string };
  enrollments: readonly Record<string, unknown>[];
  guardians: readonly Record<string, unknown>[];
  consents: Record<string, unknown>;
  documents: readonly Record<string, unknown>[];
  timeline: readonly Record<string, unknown>[];
}

export interface AcademyAdminApi {
  apiKeys(): Promise<ApiKeyList>;
  createApiKey(input: Idempotent & { name: string; access: ApiKeyAccess }): Promise<CreatedApiKey>;
  revokeApiKey(input: Idempotent & { keyId: Id<"apiKey"> }): Promise<ApiKeyView>;
  customDomains(): Promise<CustomDomainList>;
  addCustomDomain(input: Idempotent & { hostname: string }): Promise<CustomDomainView>;
  verifyCustomDomain(
    input: Idempotent & { domainId: Id<"customDomain"> },
  ): Promise<CustomDomainView>;
  removeCustomDomain(
    input: Idempotent & { domainId: Id<"customDomain"> },
  ): Promise<{ removed: boolean }>;
  athleteDataExport(input: Idempotent & { athleteId: Id<"athlete"> }): Promise<AthleteDataExport>;
}
