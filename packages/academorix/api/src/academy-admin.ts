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
}

export interface CustomDomainList {
  domains: readonly CustomDomainView[];
  /** The CNAME target every custom domain points at. */
  target: string;
  canManage: boolean;
}

/** A sandbox academy or the live academy it belongs to (row 20.28). */
export interface SandboxAcademyView {
  tenantId: string;
  name: string;
  slug: string;
}

export interface SandboxStatus {
  /** The active academy is a sandbox (test mode: staff-only notifications, no real money). */
  isSandbox: boolean;
  /** In a sandbox: the live academy it belongs to. */
  live: SandboxAcademyView | null;
  /** In a live academy: its sandbox, once created. */
  sandbox: SandboxAcademyView | null;
  /** The caller may create the sandbox and copy its settings to live (`settings.tenant.edit`). */
  canManage: boolean;
}

export type SandboxCopiedPart = "branding" | "sports" | "levelLabels";

export interface SandboxCopyResult {
  copied: readonly SandboxCopiedPart[];
  /** Branding is left out when the live academy's plan doesn't include it. */
  skipped: readonly SandboxCopiedPart[];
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
  sandboxStatus(): Promise<SandboxStatus>;
  /** Run from the live academy: its sandbox (created once, then the same one). */
  createSandbox(input: Idempotent): Promise<SandboxAcademyView>;
  /** Run from the live academy: the sandbox's branding, sports and level labels onto live. */
  copySandboxToLive(input: Idempotent): Promise<SandboxCopyResult>;
}
