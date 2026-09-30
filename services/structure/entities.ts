import {
  ltree,
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import { defineEntity, p } from "@mikro-orm/core";

/**
 * An organization within a tenant (a multi-academy group, or the default org).
 * An organization node IS a scope node.
 */
export const OrganizationRow = defineEntity({
  name: "OrganizationRow",
  tableName: "structure_organizations",
  filters: scopedFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    ...scopedColumns(),
    scopeId: publicIdRef("scope").fieldName("scope_id"),
    name: p.text(),
    isDefault: p.boolean().fieldName("is_default"),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/**
 * A branch offering classes (scope node: branch).
 * Regions, sports, facilities and capacity are attached here.
 */
export const BranchRow = defineEntity({
  name: "BranchRow",
  tableName: "structure_branches",
  filters: scopedFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    ...scopedColumns(),
    scopeId: publicIdRef("scope").fieldName("scope_id"),
    organizationScopeId: publicIdRef("scope").fieldName("organization_scope_id"),
    regionId: publicIdRef("region").fieldName("region_id"),
    name: p.text(),
    address: p.text(),
    city: p.text(),
    sports: p.array().columnType("text[]"),
    capacity: p.integer().nullable(),
    facilities: p.array().columnType("text[]").defaultRaw("'{}'"),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/**
 * A region (tax/currency zone) within a tenant.
 */
export const RegionRow = defineEntity({
  name: "RegionRow",
  tableName: "structure_regions",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    ...tenantColumns(),
    id: publicIdPk("region"),
    name: p.text(),
    currency: p.text(),
    taxRate: p.integer().fieldName("tax_rate"), // basis points (1500 = 15%)
    countries: p.array().columnType("text[]").defaultRaw("'{}'"),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/**
 * A season under an organization.
 */
export const SeasonRow = defineEntity({
  name: "SeasonRow",
  tableName: "structure_seasons",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    ...tenantColumns(),
    id: publicIdPk("season"),
    organizationScopeId: publicIdRef("scope").fieldName("organization_scope_id"),
    name: p.text(),
    status: p.text(), // upcoming | active | closed | archived
    startsOn: p.date().fieldName("starts_on"),
    endsOn: p.date().fieldName("ends_on"),
    ageCutoff: p.date().fieldName("age_cutoff"),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/**
 * A registration window for a team or season.
 */
export const RegistrationWindowRow = defineEntity({
  name: "RegistrationWindowRow",
  tableName: "structure_registration_windows",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    ...tenantColumns(),
    id: publicIdPk("window"),
    seasonId: publicIdRef("season").fieldName("season_id"),
    teamId: publicIdRef("team").nullable().fieldName("team_id"),
    name: p.text(),
    opensAt: p.datetime().columnType("timestamptz").fieldName("opens_at"),
    closesAt: p.datetime().columnType("timestamptz").fieldName("closes_at"),
    capacity: p.integer().nullable(),
    registered: p.integer().default(0),
    scope: p.text(), // team | season
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/**
 * An age eligibility rule for a season.
 */
export const AgeRuleRow = defineEntity({
  name: "AgeRuleRow",
  tableName: "structure_age_rules",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    ...tenantColumns(),
    id: publicIdPk("ageRule"),
    seasonId: publicIdRef("season").fieldName("season_id"),
    ageGroup: p.text().fieldName("age_group"),
    cutoff: p.date(),
    minAge: p.integer().nullable().fieldName("min_age"),
    maxAge: p.integer().fieldName("max_age"),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

/**
 * A team profile (the team's scope node lives in tenancy).
 * This is the local read model owned by structure service.
 */
export const TeamProfileRow = defineEntity({
  name: "TeamProfileRow",
  tableName: "structure_team_profiles",
  filters: scopedFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    ...scopedColumns(),
    teamId: publicIdPk("team").fieldName("team_id"),
    seasonId: publicIdRef("season").nullable().fieldName("season_id"),
    name: p.text(),
    sportKey: p.text().fieldName("sport_key"),
    ageGroup: p.text().fieldName("age_group"),
    level: p.text(),
    capacity: p.integer(),
    status: p.text(),
    coaches: p.json<{ staffId: string; role: "head_coach" | "coach" }[]>().defaultRaw("'[]'"),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

export type Organization = InferEntity<typeof OrganizationRow>;
export type Branch = InferEntity<typeof BranchRow>;
export type Region = InferEntity<typeof RegionRow>;
export type Season = InferEntity<typeof SeasonRow>;
export type RegistrationWindow = InferEntity<typeof RegistrationWindowRow>;
export type AgeRule = InferEntity<typeof AgeRuleRow>;
export type TeamProfile = InferEntity<typeof TeamProfileRow>;

// Re-export for convenience
export type { InferEntity } from "@mikro-orm/core";
