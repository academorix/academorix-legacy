import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of this service's entities (platform foundations F7, wave 1: data
 * and a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 *
 * The choices: AGENTS.md says every table is public or internal. What a site shows (names,
 * a branch's address, city, sports and facilities, a team's age group and level) is public; the
 * coach names copied into a team profile are personal; ids, capacity, tax and timestamps are
 * internal. Custom attribute definitions hold no answers: internal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  OrganizationRow: {
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    name: "public",
    isDefault: "internal",
    createdAt: "internal",
    updatedAt: "internal",
  },
  BranchRow: {
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    organizationScopeId: "internal",
    regionId: "internal",
    name: "public",
    address: "public",
    city: "public",
    sports: "public",
    capacity: "internal",
    facilities: "public",
    createdAt: "internal",
    updatedAt: "internal",
  },
  RegionRow: {
    tenantId: "internal",
    id: "internal",
    name: "public",
    currency: "public",
    taxRate: "internal",
    countries: "public",
    createdAt: "internal",
    updatedAt: "internal",
  },
  TeamProfileRow: {
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    teamId: "internal",
    seasonId: "internal",
    name: "public",
    sportKey: "public",
    ageGroup: "public",
    level: "public",
    capacity: "internal",
    status: "internal",
    coaches: "personal",
    createdAt: "internal",
    updatedAt: "internal",
  },
  CustomAttributeRow: {
    tenantId: "internal",
    id: "internal",
    key: "internal",
    entityType: "internal",
    sportKey: "internal",
    type: "internal",
    label: "internal",
    validation: "internal",
    version: "internal",
    archivedAt: "internal",
    createdAt: "internal",
    updatedAt: "internal",
  },
});
