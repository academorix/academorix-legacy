import { defineSettings } from "@academorix/settings";

/*
 * tenancy's settings (spec 049 Definitions File — data only, never an Encore primitive; the
 * Settings Service and `pnpm settings:gen` import it).
 *
 * `units.system` (X.46, Settings → General → Units): how measured distances and speeds read
 * across the console (wearable sessions, team load). Values are stored in SI units everywhere;
 * this key only changes how they are shown, for everyone in the academy.
 *
 * Retention (Settings → Data & privacy; docs/policies/tenant-erasure.md, owner decision
 * 2026-10-15): how long an erased academy's kept records stay. The platform value is the floor
 * (`stricterOnly: min`): an academy may lengthen a period, never shorten it. Tenancy snapshots
 * the four values when erasure starts (`ErasureRetentionV1`) and every service acts on that copy.
 */

const TENANT_EDIT = "settings.tenant.edit";

/** Platform defaults (and floors) of the retention keys — the owner-approved policy values. */
export const RETENTION_DEFAULTS = {
  /** 10 years after the VAT period (Bahrain NBR since 2024; Saudi ZATCA is 6). */
  financialYears: 10,
  /** A sealed safeguarding case: until the child turns 25 … */
  safeguardingAge: 25,
  /** … or 7 years after the case closed, whichever is later. */
  safeguardingYearsAfterClose: 7,
  /** The audit log's standard retention class (@academorix/audit RETENTION_CLASSES.standard). */
  auditYears: 3,
} as const;

const retention = (
  key: string,
  fallback: number,
  order: number,
  ui: { min: number; max: number; unit: string },
) => ({
  type: "integer" as const,
  default: fallback,
  scopes: ["platform", "tenant"] as const,
  permission: { tenant: TENANT_EDIT },
  sensitivity: "public" as const,
  stricterOnly: { kind: "min" as const },
  i18n: { label: `setting.${key}`, description: `setting.${key}.description` },
  keywords: ["retention", "erasure", "delete", "gdpr", "pdpl", "vat"],
  page: "privacy",
  group: "retention",
  order,
  ui,
  surfaces: ["console"] as const,
});

export default defineSettings("tenancy", {
  "units.system": {
    type: "enum",
    default: "metric",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: { label: "setting.units.system", description: "setting.units.system.description" },
    keywords: ["units", "metric", "imperial", "km", "miles"],
    page: "general",
    group: "units",
    order: 1,
    ui: {
      options: [
        { id: "metric", i18n: "setting.option.units.metric" },
        { id: "imperial", i18n: "setting.option.units.imperial" },
      ],
    },
    surfaces: ["console"],
  },
  "privacy.retention.financialYears": retention(
    "privacy.retention.financialYears",
    RETENTION_DEFAULTS.financialYears,
    1,
    { min: 6, max: 30, unit: "setting.unit.years" },
  ),
  "privacy.retention.safeguardingAge": retention(
    "privacy.retention.safeguardingAge",
    RETENTION_DEFAULTS.safeguardingAge,
    2,
    { min: 25, max: 40, unit: "setting.unit.yearsOfAge" },
  ),
  "privacy.retention.safeguardingYearsAfterClose": retention(
    "privacy.retention.safeguardingYearsAfterClose",
    RETENTION_DEFAULTS.safeguardingYearsAfterClose,
    3,
    { min: 7, max: 30, unit: "setting.unit.years" },
  ),
  "privacy.retention.auditYears": retention(
    "privacy.retention.auditYears",
    RETENTION_DEFAULTS.auditYears,
    4,
    { min: 1, max: 30, unit: "setting.unit.years" },
  ),
});
