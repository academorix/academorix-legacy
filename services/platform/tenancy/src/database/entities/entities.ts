import { ltree, publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/** The paying customer above academies. Global registry (no tenant_id). */
export const AccountRow = defineEntity({
  name: "AccountRow",
  tableName: "accounts",
  properties: {
    id: publicIdPk("account"),
    name: p.text(),
    /** The organization's own address `<slug>.<apex>` (sign-in by realm, realms.ts); one namespace with tenants.slug. */
    slug: p.text().nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz").nullable(),
  },
});

/** A user's role in an account (organization). Global registry; user ids are identity's. */
export const AccountMemberRow = defineEntity({
  name: "AccountMemberRow",
  tableName: "account_members",
  properties: {
    accountId: publicIdPk("account"),
    userId: p.text().primary(),
    role: p.text(), // owner | admin | viewer (@academorix/domain ORG_ROLES)
    /** Academies (`ten_…`) an admin / viewer reaches; null = every academy (always, for owners). */
    academyIds: p.array().columnType("text[]").nullable(),
    /** Who added the member (`usr_…`); null for the founder and the backfill. */
    addedBy: p.text().nullable(),
    /** `sso` when single sign-on or SCIM made the member (sso-members.ts); null otherwise. */
    source: p.text().nullable(),
    /** A guest found holding an owner or admin role at sign-in (option A, FIG-88; org-sso-sign-in.ts). */
    guestFlaggedAt: p.datetime().columnType("timestamptz").nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** The organization home's read model: one academy's headline figures. Tenant-owned (RLS). */
export const AcademyRollupRow = defineEntity({
  name: "AcademyRollupRow",
  tableName: "academy_rollups",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    currency: p.text(),
    activeAthletes: p.integer().default(0),
    overdueInvoices: p.integer().default(0),
    overdueMinor: p.bigint("number").default(0),
    collected30dMinor: p.bigint("number").fieldName("collected_30d_minor").default(0),
    safeguardingConcerns30d: p.integer().fieldName("safeguarding_concerns_30d").default(0),
    dirty: p.boolean().default(true),
    refreshedAt: p.datetime().columnType("timestamptz").nullable(),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** safety `concern_raised` alerts (ids + time only) for the roll-up's 30-day count. Tenant-owned. */
export const RollupConcernRow = defineEntity({
  name: "RollupConcernRow",
  tableName: "rollup_concerns",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    alertKey: p.text().primary(),
    occurredAt: p.datetime().columnType("timestamptz"),
  },
});

/** One academy — the isolation boundary. Global registry: its own id IS the tenant id. */
export const TenantRow = defineEntity({
  name: "TenantRow",
  tableName: "tenants",
  properties: {
    id: publicIdPk("tenant"),
    accountId: publicIdRef("account"),
    slug: p.text().unique(),
    /** The slug before the last change; it still resolves here until `previousSlugUntil`. */
    previousSlug: p.text().nullable(),
    previousSlugUntil: p.datetime().columnType("timestamptz").nullable(),
    name: p.text(),
    businessType: p.text(),
    logoUrl: p.text().nullable(),
    brandColor: p.text(),
    /**
     * RETIRED (row 2.8): the Tenant Theme Input is the settings key `branding.theme`. This column
     * only holds a not-yet-moved value; theme-store.ts copies it into the key on first read or
     * write, then clears it. A later migration drops it once every row is null.
     */
    theme: p
      .json<Record<string, unknown>>()
      .nullable()
      .comment(
        "RETIRED (row 2.8): moved to the settings key branding.theme; holds only a not-yet-moved value",
      ),
    reportingCurrency: p.text(),
    sports: p
      .json<{ sportKey: string; enabled: boolean; terminology?: Record<string, string> }[]>()
      .defaultRaw("'[]'"),
    flags: p.json<Record<string, boolean>>().defaultRaw("'{}'"),
    /** The App Store review academy (the one fictional academy production holds): left out of
     *  the trial sweep, billing / dunning and marketing dispatch; labelled for operators. */
    isDemo: p.boolean().default(false),
    /** Data residency (row 20.35, ADR 0046): the academy's home region, a registry id; fixed at
     *  creation (`DATA_REGION_IDS`, migration 43). */
    dataRegion: p.text().default("uae"),
    /** A sandbox academy: the live academy it belongs to (tenancy/sandbox.ts); null = live. */
    sandboxOf: publicIdRef("tenant").nullable(),
    /** active | setup | suspended | closing | erasing | erased (apps/academorix/docs/src/internal/policies/tenant-erasure.md). */
    status: p.text(),
    /** Closure requested at (status `closing` only); erasure starts no earlier than `eraseAfter`. */
    closingAt: p.datetime().columnType("timestamptz").nullable(),
    eraseAfter: p.datetime().columnType("timestamptz").nullable(),
    /** Operator-initiated closures: the audited reason. */
    closureReason: p.text().nullable(),
    /** owner | operator. */
    closureSource: p.text().nullable(),
    /** When every service had reported its erasure (status `erased`). */
    erasedAt: p.datetime().columnType("timestamptz").nullable(),
    /** Retention periods in force when erasure began (the academy's settings are erased with it). */
    retentionFinancialYears: p.integer().nullable(),
    /** tax.vat.period at erasure start: quarterly (default) or monthly. */
    retentionVatPeriod: p.text().nullable(),
    retentionSafeguardingYears: p.integer().nullable(),
    retentionAuditYears: p.integer().nullable(),
    /** The user who held the owner role when closing started: the certificate's only reader (ACA-854). */
    closureOwnerUserId: publicIdRef("user").nullable(),
    /** The certificate of erasure (platform/files `erasure_certificates`), once issued. */
    erasureCertificateFileId: publicIdRef("file").nullable(),
    erasureCertificateIssuedAt: p.datetime().columnType("timestamptz").nullable(),
    /** When the daily sweep deleted the certificate (end of `retention.audit.years`). */
    erasureCertificateDeletedAt: p.datetime().columnType("timestamptz").nullable(),
    /** Where a self-served academy is based (ISO 3166-1 alpha-2); null when we provisioned it. */
    country: p.text().nullable(),
    /** The language a self-served academy started in (en | ar). */
    defaultLocale: p.text().nullable(),
    /** When the owner pressed Go live (readiness.ts); null = setup mode (nothing reaches families). */
    liveAt: p.datetime().columnType("timestamptz").nullable(),
    /**
     * "Verified academy" (ACA-2165, migration 49): when every verification item its kind needs was
     * approved by a person at Academorix; cleared when one stops being approved. Set only by
     * requirements-ops.ts in the decision's transaction.
     */
    verifiedAt: p.datetime().columnType("timestamptz").nullable(),
    /**
     * The data processing agreement the academy accepted (`DPA_VERSION` in @academorix/domain, e.g.
     * "v1.0"), written at sign-up; "v1.0 (pre-record)" for academies founded before it was recorded
     * (migration 65); null = none accepted (an academy we provision). Shown read-only in Ops.
     */
    dpaVersionAccepted: p.text().nullable(),
    /** When the DPA was accepted; null for a pre-record academy or none. */
    dpaAcceptedAt: p.datetime().columnType("timestamptz").nullable(),
    /** The user public id (usr_…) who accepted it for the academy; null for a pre-record academy or none. */
    dpaAcceptedBy: p.text().nullable(),
    /**
     * "Modules added to this type" (ACA-2583, migration 70): module keys the business type leaves
     * out that an operator added for this academy (type-modules.ts). Read by the server's type rule.
     */
    typeModulesAdded: p.json<string[]>().defaultRaw("'[]'"),
    /** When config's stored overrides of `true` for those modules were moved here (once); null = not yet. */
    typeModulesMovedAt: p.datetime().columnType("timestamptz").nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
  },
});

/** The academy's Academorix plan. No row = provisioned by us: no plan limits. */
export const TenantPlanRow = defineEntity({
  name: "TenantPlanRow",
  tableName: "tenant_plans",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    plan: p.text(),
    source: p.text(),
    /** trialing | active | read_only (@academorix/domain AcademyPlanStatus). */
    status: p.text(),
    /** When the 15-day trial ends; null for an academy that never had one. */
    trialEndsAt: p.datetime().columnType("timestamptz").nullable(),
    /** The length in days this trial was made with (the catalogue's then); null = no trial, or the code's 15. */
    trialDays: p.integer().nullable(),
    /**
     * The last trial notice sent, as days from the trial's end (−7, −1, 0, 30, 60, 83, 89; Legal
     * v2.2 T11, `@academorix/domain` TRIAL_NOTICE_OFFSETS); null = none yet. Column
     * `trial_reminder_day` (migration 69 moved the old trial days to offsets).
     */
    trialNoticeOffset: p.integer().nullable().fieldName("trial_reminder_day"),
    /** L13: the founding offer key (`@academorix/domain` FOUNDING_OFFER_KEY) from the invite, or null. */
    offer: p.text().nullable(),
    /** When the offer was granted (at founding); the free months run from here. Null without one. */
    offerGrantedAt: p.datetime().columnType("timestamptz").nullable(),
    /** ACA-2135: when the notice of the first charge after the free months went out; null = not yet. */
    offerNoticeSentAt: p.datetime().columnType("timestamptz").nullable(),
    startedAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** A legal entity that issues invoices. Account-owned: visible from every academy of the account. */
export const BusinessEntityRow = defineEntity({
  name: "BusinessEntityRow",
  tableName: "business_entities",
  properties: {
    id: publicIdPk("entity"),
    ...tenantColumns(),
    accountId: publicIdRef("account"),
    legalName: p.text(),
    country: p.text(),
    type: p.text(),
    vatNumber: p.text().nullable(),
    /** unconfirmed (default) | not_registered | registered: only `registered` charges VAT. */
    vatStatus: p.text().default("unconfirmed"),
    /** `registered` charges VAT on invoices issued on or after this day; null = always. */
    vatEffectiveFrom: p.date().nullable(),
    crNumber: p.text().nullable(),
    address: p.text(),
    bankName: p.text().nullable(),
    bankAccountName: p.text().nullable(),
    iban: p.text().nullable(),
    /** Legal documents for verification: file metadata only (platform/files holds the bytes). */
    documents: p
      .json<{ id: string; name: string; mime: string; sizeBytes: number }[]>()
      .defaultRaw("'[]'"),
    verificationStatus: p.text().default("unverified"),
    status: p.text(),
    assignedScopeIds: p.array().columnType("text[]").defaultRaw("'{}'"),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** The levels a tenant uses and its label overrides (TenantScopeConfig). */
export const ScopeConfigRow = defineEntity({
  name: "ScopeConfigRow",
  tableName: "scope_configs",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    enabled: p.array().columnType("text[]"),
    labels: p.json<Record<string, { label?: string; pluralLabel?: string }>>().defaultRaw("'{}'"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/** A node of the scope tree. Its id IS the scope id every scoped row refers to. */
export const ScopeRow = defineEntity({
  name: "ScopeRow",
  tableName: "scopes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("scope"),
    ...tenantColumns(),
    type: p.text(),
    name: p.text(),
    path: ltree(),
    parentId: publicIdRef("scope").nullable(),
    status: p.text(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

export type Tenant = InferEntity<typeof TenantRow>;
export type Scope = InferEntity<typeof ScopeRow>;
export type BusinessEntity = InferEntity<typeof BusinessEntityRow>;
export type AccountMember = InferEntity<typeof AccountMemberRow>;
export type AcademyRollupRecord = InferEntity<typeof AcademyRollupRow>;
