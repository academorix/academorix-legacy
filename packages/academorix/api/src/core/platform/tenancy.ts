import type {
  Account,
  Id,
  Role,
  ScopeLevelChangePreview,
  ScopeNode,
  Tenant,
  TenantMembership,
  TenantScopeConfig,
} from "@academorix/domain";

/*
 * Tenancy read model and writes (`platform/tenancy` + `identity.switchTenant`).
 *
 * The active tenant is session state. `switchTenant` takes a tenant id only as a *hint*:
 * the server checks it against the caller's memberships and answers `not_found` for anything
 * else (no existence leak). After that, no request carries a tenant or scope — the session
 * does. The scope a list is filtered to (the header's scope switcher) is a view filter within
 * the caller's grants, validated the same way.
 */

export interface TenancySnapshot {
  account: Pick<Account, "id" | "name"> | null;
  tenant: Tenant;
  /** Every academy the caller belongs to (drives the tenant switcher). */
  memberships: readonly TenantMembership[];
  /** The levels this tenant uses and its label overrides; resolve with the product's type set. */
  scopeConfig: TenantScopeConfig;
  /** The part of the tree the caller can see: granted subtrees plus their ancestors. */
  scopes: readonly ScopeNode[];
  /** ltree paths the caller holds grants on in this tenant. */
  grantedPaths: readonly string[];
  /** The caller's console role in this tenant, if any (presentation only). */
  consoleRole: Role | null;
  /** Flags / entitlements for this tenant. */
  flags: Readonly<Record<string, boolean>>;
}

export interface ScopeNodeInput {
  /** Set to rename or move an existing node. */
  id?: Id<"scope">;
  type: string;
  parentId: Id<"scope"> | null;
  name: string;
}

export interface ScopeLevelsResult {
  preview: ScopeLevelChangePreview;
  applied: boolean;
  snapshot: TenancySnapshot;
}

/**
 * An academy's closure (apps/academorix/help/src/internal/policies/tenant-erasure.md): `closing` is the 30-day read-only grace
 * period, cancellable by the owner; `erasing` comes after `eraseAfter`; `erased` once every
 * service has reported. Both are final.
 */
export interface AcademyClosure {
  status: "setup" | "active" | "suspended" | "closing" | "erasing" | "erased" | (string & {});
  closingAt: string | null;
  eraseAfter: string | null;
  /** Each service's erasure receipt so far (`erasing` / `erased`); empty before. */
  receipts: AcademyClosureReceipt[];
  /** How many services report a receipt. */
  expectedServices: number;
  /**
   * The certificate of erasure (ACA-854), for the owner who closed the academy only; null for
   * everyone else and until every service has reported.
   */
  certificateFileId: string | null;
  certificateIssuedAt: string | null;
}

/** One service's erasure receipt: its name, when it reported, the carve-out tables it kept. */
export interface AcademyClosureReceipt {
  service: string;
  handledAt: string;
  retained: string[];
}

export interface TenancyApi {
  /** `GET /tenancy/context` — the active tenant's structure for TenantProvider. */
  tenancy(): Promise<TenancySnapshot>;
  /** `POST /identity/switch-tenant` — `tenantId` is a hint checked against memberships. */
  switchTenant(input: { idempotencyKey: string; tenantId: string }): Promise<TenancySnapshot>;
  /** Create, rename or move a scope node (owners / admins). Moving rewrites every path below. */
  saveScopeNode(input: { idempotencyKey: string } & ScopeNodeInput): Promise<ScopeNode>;
  /**
   * Change the levels the tenant uses (and their labels). `dryRun: true` returns the migration
   * preview; a commit applies it in one step, or fails `failed_precondition` with the reasons.
   */
  setScopeLevels(input: {
    idempotencyKey: string;
    config: TenantScopeConfig;
    dryRun: boolean;
  }): Promise<ScopeLevelsResult>;
  /** `GET /tenancy/close` — the closure state (owner only). */
  academyClosure(): Promise<AcademyClosure>;
  /** `POST /tenancy/close` — start the grace period; `academyName` must match exactly. */
  closeAcademy(input: { idempotencyKey: string; academyName: string }): Promise<AcademyClosure>;
  /** `POST /tenancy/close/cancel` — back to `active` while still `closing`. */
  cancelAcademyClosure(input: { idempotencyKey: string }): Promise<AcademyClosure>;
  /**
   * `GET /tenancy/close/certificate` — a five-minute link to the certificate of erasure, for the
   * owner who closed the academy only (`not_found` for anyone else).
   */
  closureCertificate(): Promise<{ url: string; expiresAt: string }>;
}
