import { ltree, publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/** The paying customer above academies. Global registry (no tenant_id). */
export const AccountRow = defineEntity({
  name: "AccountRow",
  tableName: "accounts",
  properties: {
    id: publicIdPk("account"),
    name: p.text(),
    createdAt: p.datetime().columnType("timestamptz"),
  },
});

/** A user's role in an account (organization). Global registry; user ids are identity's. */
export const AccountMemberRow = defineEntity({
  name: "AccountMemberRow",
  tableName: "account_members",
  properties: {
    accountId: publicIdPk("account"),
    userId: p.text().primary(),
    role: p.text(), // owner | admin | viewer
    createdAt: p.datetime().columnType("timestamptz"),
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
    name: p.text(),
    businessType: p.text(),
    logoUrl: p.text().nullable(),
    brandColor: p.text(),
    /** Spec 043 Tenant Theme Input (null = baseline), gated by `academyBranding` (theme.ts). */
    theme: p.json<Record<string, unknown>>().nullable(),
    reportingCurrency: p.text(),
    sports: p
      .json<{ sportKey: string; enabled: boolean; terminology?: Record<string, string> }[]>()
      .defaultRaw("'[]'"),
    flags: p.json<Record<string, boolean>>().defaultRaw("'{}'"),
    /** The App Store review academy (the one fictional academy production holds): left out of
     *  the trial sweep, billing / dunning and marketing dispatch; labelled for operators. */
    isDemo: p.boolean().default(false),
    /** Data residency (row 20.35): the region the academy's data lives in (DATA_REGIONS). */
    dataRegion: p.text().default("primary"),
    /** A sandbox academy: the live academy it belongs to (tenancy/sandbox.ts); null = live. */
    sandboxOf: publicIdRef("tenant").nullable(),
    /** active | setup | suspended | closing | erasing (docs/policies/tenant-erasure.md). */
    status: p.text(),
    /** Closure requested at (status `closing` only); erasure starts no earlier than `eraseAfter`. */
    closingAt: p.datetime().columnType("timestamptz").nullable(),
    eraseAfter: p.datetime().columnType("timestamptz").nullable(),
    /** Operator-initiated closures: the audited reason. */
    closureReason: p.text().nullable(),
    /** owner | operator. */
    closureSource: p.text().nullable(),
    /** Where a self-served academy is based (ISO 3166-1 alpha-2); null when we provisioned it. */
    country: p.text().nullable(),
    /** The language a self-served academy started in (en | ar). */
    defaultLocale: p.text().nullable(),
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
    /** The last trial-day reminder sent (10, 14); null = none yet. */
    trialReminderDay: p.integer().nullable(),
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
    crNumber: p.text().nullable(),
    address: p.text(),
    bankName: p.text().nullable(),
    bankAccountName: p.text().nullable(),
    iban: p.text().nullable(),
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
