import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import type { CustomAttributeLabel, CustomAttributeValidation } from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/**
 * An organization within a tenant (a multi-academy group, or the default org).
 * An organization node IS a scope node.
 */
export const OrganizationRow = defineEntity({
  name: "OrganizationRow",
  tableName: "structure_organizations",
  filters: scopedFilters(),
  properties: {
    ...scopedColumns(),
    scopeId: publicIdPk("scope").fieldName("scope_id"),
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
    ...scopedColumns(),
    scopeId: publicIdPk("scope").fieldName("scope_id"),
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
 * A team profile (the team's scope node lives in tenancy).
 * This is the local read model owned by structure service.
 */
export const TeamProfileRow = defineEntity({
  name: "TeamProfileRow",
  tableName: "structure_team_profiles",
  filters: scopedFilters(),
  properties: {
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

/**
 * An academy-defined custom field (row 2.52b). Values live in the record's `attributes` JSONB;
 * the row is archived, never deleted, so stored values keep a definition.
 */
export const CustomAttributeRow = defineEntity({
  name: "CustomAttributeRow",
  tableName: "structure_custom_attributes",
  filters: tenantFilters(),
  properties: {
    ...tenantColumns(),
    id: publicIdPk("customAttribute"),
    key: p.text(),
    entityType: p.text().fieldName("entity_type"),
    sportKey: p.text().nullable().fieldName("sport_key"),
    type: p.text(),
    label: p.json<CustomAttributeLabel>(),
    validation: p.json<CustomAttributeValidation>().defaultRaw("'{}'"),
    version: p.integer().default(1),
    archivedAt: p.datetime().columnType("timestamptz").nullable().fieldName("archived_at"),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

export type Organization = InferEntity<typeof OrganizationRow>;
export type Branch = InferEntity<typeof BranchRow>;
export type Region = InferEntity<typeof RegionRow>;
export type TeamProfile = InferEntity<typeof TeamProfileRow>;
export type CustomAttribute = InferEntity<typeof CustomAttributeRow>;
