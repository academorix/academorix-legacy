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
 *
 * `branding.theme` (spec 043): the academy's Tenant Theme Input (logo pair, colours, radius,
 * typeface, default mode). One editor — tenancy's `PATCH /tenancy/theme` (theme.ts: the
 * `academyBranding` entitlement, the contrast / font rules, logo attachment, audit) — writes it
 * through the settings service's system move, so the key is `operatorOnly`; null = the
 * Academorix baseline. Read back by tenancy for the theme endpoints, the academy profile
 * (sign-in pages) and the summaries email uses.
 *
 * `pages.values` (the Settings pages' stored values, `GET|PATCH /settings/:key`): one JSON map
 * `{ <page>: { <field>: value } }` per academy and per scope node — the page names are the
 * console's, free-form by contract, so the key holds the map rather than one key per field.
 * Written only through tenancy's `PATCH /settings/:key` (the page merge, the 200-field cap,
 * its own audit) — `operatorOnly` for the same reason.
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

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A page's field value, as `GET /settings/:key` serves it. */
const isPageValue = (v: unknown): boolean =>
  v === null ||
  typeof v === "string" ||
  typeof v === "number" ||
  typeof v === "boolean" ||
  (Array.isArray(v) && v.every((x) => typeof x === "string"));

export default defineSettings("tenancy", {
  "branding.theme": {
    type: "json",
    default: null,
    scopes: ["tenant"],
    operatorOnly: true,
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    i18n: { label: "setting.branding.theme" },
    keywords: ["logo", "brand", "colour", "theme"],
    page: "branding",
    group: "theme",
    order: 1,
    ui: { customPage: "branding" },
    surfaces: ["console"],
    // The theme's own rules (contrast, vetted fonts, logos) are checked by tenancy's endpoint
    // with @academorix/theming, which plain-Node codegen cannot load; here: a JSON object or null.
    validate: (v) => (v === null || isObj(v) ? null : "must be a theme object or null"),
  },
  "pages.values": {
    type: "json",
    default: {},
    scopes: ["tenant", "node"],
    operatorOnly: true,
    permission: { tenant: TENANT_EDIT, node: TENANT_EDIT },
    // The pages are read with `settings.tenant.view` (tenancy's `GET /settings/:key`).
    sensitivity: "pii",
    viewPermission: "settings.tenant.view",
    i18n: { label: "setting.pages.values" },
    page: "pages",
    group: "values",
    order: 1,
    ui: { customPage: "settings-pages" },
    surfaces: ["console"],
    validate: (v) =>
      isObj(v) &&
      Object.values(v).every((page) => isObj(page) && Object.values(page).every(isPageValue))
        ? null
        : "must map each page to its field values",
  },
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
