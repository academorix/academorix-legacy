import type { Id } from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

/*
 * Settings controls that act on the academy as a whole (BL 3.1):
 *   - API keys (Settings → Integrations & API) — identity; the secret is in the create answer only
 *   - custom domains (Settings → Domains) — tenancy; DNS-verified
 *   - an athlete's data export for a data subject access request (Settings → Data & privacy) —
 *     people; audited as `record.exported`
 * The tenant is the session's, never a parameter.
 */

export type ApiKeyAccess = "read" | "write";
/** A key's level on one permission group (row 20.30); a group left out is none. */
export type ApiKeyLevel = "full" | "read";

export interface ApiKeyView {
  id: Id<"apiKey">;
  name: string;
  /** The key's first characters, to recognise it — never enough to use it. */
  prefix: string;
  /** "write" when any group is Full (derived on the server). */
  access: ApiKeyAccess;
  /** The node the key acts within; null = the whole academy. */
  scopePath: string | null;
  /** Permission group id -> level; null = an older key acting with all its creator's grants. */
  permissions: Readonly<Record<string, ApiKeyLevel>> | null;
  /** After this the key stops working; null = no expiry. */
  expiresAt: string | null;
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

export interface CreateApiKeyInput {
  name: string;
  /** A node the creator holds; null = the whole academy. */
  scopePath: string | null;
  /** At least one group; each capped by the creator's own grants (the server refuses more). */
  permissions: Record<string, ApiKeyLevel>;
  expiresAt: string | null;
}

export interface CreatedApiKey {
  key: ApiKeyView;
  /** Shown once. Not stored anywhere — lose it and create a new key. */
  secret: string;
}

export interface RotatedApiKey extends CreatedApiKey {
  /** The key that was replaced, now revoked. */
  revoked: ApiKeyView;
}

export type CustomDomainProblem = "txt_missing" | "txt_mismatch" | "not_routed";

/**
 * What a custom domain serves: the console, the academy website (ADR-0021 §4), or an
 * organisation's hub page (`hub`: listed and managed only by the hub's own endpoints).
 */
export type CustomDomainPurpose = "console" | "website" | "hub";

export interface CustomDomainView {
  id: Id<"customDomain">;
  hostname: string;
  purpose: CustomDomainPurpose;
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
  /** The name of the member who added it, as it was then ("Added … by Mariam Saleh"). */
  createdByName: string | null;
  /**
   * True when the member who added it has erased their account (the name above was cleared): the
   * console reads "Added by a former member". False while a name is shown.
   */
  addedByFormerMember: boolean;
  /** What the last check found at the routing name when it points elsewhere ("parking.registrar.example"). */
  foundCname: string | null;
  /** When the certificate ends (ISO), once it is issued ("Valid until 10 Feb 2027"). */
  certificateValidUntil: string | null;
  /** A hub's main address: the free address forwards to it once it is live. */
  isMain: boolean;
  /** Not live yet: the background check's pace (minutes), until when it runs, and whether it paused. */
  checkEveryMinutes: number;
  checkingUntil: string | null;
  checkingPaused: boolean;
  /** The daily check of a live domain ("Checked every day · last check …"); null until the first. */
  health: CustomDomainHealth | null;
}

/** The daily check of a live domain: DNS records and certificate. */
export interface CustomDomainHealth {
  status: "healthy" | "attention";
  checkedAt: string;
  dns: "found" | "changed" | "missing";
  /** The value at the routing name when it changed. */
  foundCname: string | null;
  certificate: "valid" | "failed";
  /** The domain keeps opening until then when it needs attention. */
  opensUntil: string | null;
}

export type CustomDomainStage = "added" | "dns_verified" | "certificate_issued" | "live";

export interface CustomDomainRecord {
  purpose: "ownership" | "routing";
  type: "TXT" | "CNAME";
  name: string;
  value: string;
  status: "pending" | "verified";
}

/** One-click DNS setup at the domain's provider (Domain Connect); `offered` false = manual only. */
export interface DomainConnectOffer {
  offered: boolean;
  providerName: string | null;
  applyUrl: string | null;
}

export interface CustomDomainList {
  domains: readonly CustomDomainView[];
  /** The CNAME target a console domain points at (each record carries its own value). */
  target: string;
  /** False when certificates for custom domains aren't set up in this environment. */
  certificatesConfigured: boolean;
  canManage: boolean;
}

export type ReplyToStatus = "none" | "pending" | "verified";

/**
 * Where the academy's email Reply-To stands (spec 057 V.7): the address is the settings key
 * `branding.email.replyTo`; it is used on academy mail only once `verified` by a mailed code.
 */
export interface ReplyToVerificationView {
  /** The saved address; null when none is saved or the caller can't manage branding. */
  address: string | null;
  status: ReplyToStatus;
  /** When the code that can still be entered was mailed; null = no such code. */
  codeSentAt: string | null;
  /** When that code stops working; null = no usable code, send a new one. */
  codeExpiresAt: string | null;
  /** Wrong tries left on that code (0 without one). */
  attemptsLeft: number;
  /** When a new code can be sent; null = now. */
  resendAvailableAt: string | null;
  verifiedAt: string | null;
  /** Minutes a code works. */
  codeTtlMinutes: number;
  canManage: boolean;
}

/** A workspace address change (row 20.15): the old slug still leads here until `redirectUntil`. */
export interface WorkspaceSlugChange {
  slug: string;
  previousSlug: string | null;
  redirectUntil: string | null;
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

export type SandboxCopiedPart = "branding" | "sports" | "levelLabels" | "settings" | "plans";

export interface SandboxCopyResult {
  copied: readonly SandboxCopiedPart[];
  /** Branding is left out when the live plan doesn't include it; settings / plans when nothing differed. */
  skipped: readonly SandboxCopiedPart[];
  /** Settings keys written to live. */
  settingsCopied: number;
  /** Settings keys the caller can't set on live (plan gate, lock, permission). */
  settingsSkipped: number;
  plansCopied: number;
  packsCopied: number;
  priceVersionsCopied: number;
}

/** Everything people holds about one athlete (a JSON document for the person who asked). */
export interface AthleteDataExport {
  generatedAt: string;
  /** Where the academy holds this data (ADR 0046): its home region id, e.g. `uae`. */
  dataRegion: string;
  athlete: Record<string, unknown> & { id: string; firstName: string; lastName: string };
  enrollments: readonly Record<string, unknown>[];
  guardians: readonly Record<string, unknown>[];
  consents: Record<string, unknown>;
  documents: readonly Record<string, unknown>[];
  timeline: readonly Record<string, unknown>[];
}

export interface AcademyAdminApi {
  apiKeys(): Promise<ApiKeyList>;
  createApiKey(input: Idempotent & CreateApiKeyInput): Promise<CreatedApiKey>;
  revokeApiKey(input: Idempotent & { keyId: Id<"apiKey"> }): Promise<ApiKeyView>;
  /** New secret (shown once) for the same name, scope and permissions; the old key is revoked. */
  rotateApiKey(input: Idempotent & { keyId: Id<"apiKey"> }): Promise<RotatedApiKey>;
  customDomains(): Promise<CustomDomainList>;
  addCustomDomain(
    input: Idempotent & { hostname: string; purpose?: CustomDomainPurpose },
  ): Promise<CustomDomainView>;
  verifyCustomDomain(
    input: Idempotent & { domainId: Id<"customDomain"> },
  ): Promise<CustomDomainView>;
  removeCustomDomain(
    input: Idempotent & { domainId: Id<"customDomain"> },
  ): Promise<{ removed: boolean }>;
  /**
   * "Send these steps by email": the two DNS records, to the caller's own address or the one given
   * (the person who runs the DNS). Answers the address with its middle hidden.
   */
  emailCustomDomainSteps(
    input: Idempotent & { domainId: Id<"customDomain">; to?: string },
  ): Promise<{ sentTo: string }>;
  /** Can this domain's DNS records be set up at its provider in one click? */
  domainConnectOffer(input: { domainId: Id<"customDomain"> }): Promise<DomainConnectOffer>;
  /** The Reply-To's verification status; the address only for `settings.tenant.edit`. */
  replyToVerification(): Promise<ReplyToVerificationView>;
  /** Mail a new one-time code to the saved Reply-To address. */
  sendReplyToCode(input: Idempotent): Promise<ReplyToVerificationView>;
  /** Enter the mailed code; from then academy mail carries the Reply-To. */
  confirmReplyTo(input: Idempotent & { code: string }): Promise<ReplyToVerificationView>;
  /** Move the academy to `<slug>.`; owners / admins (`settings.tenant.edit`). */
  changeWorkspaceSlug(input: Idempotent & { slug: string }): Promise<WorkspaceSlugChange>;
  athleteDataExport(input: Idempotent & { athleteId: Id<"athlete"> }): Promise<AthleteDataExport>;
  sandboxStatus(): Promise<SandboxStatus>;
  /** Run from the live academy: its sandbox (created once, then the same one). */
  createSandbox(input: Idempotent): Promise<SandboxAcademyView>;
  /** Run from the live academy: the sandbox's branding, sports and level labels onto live. */
  copySandboxToLive(input: Idempotent): Promise<SandboxCopyResult>;
}
