import { checkUploadFile, isApiError, type UploadRejection } from "@academorix/api";
import type {
  Finding,
  FindingCode,
  FindingSubject,
  ModePreference,
  TenantThemeInput,
} from "@academorix/theming";

import { LOGO_ACCEPT, LOGO_ACCEPT_SVG } from "../../../../lib/logo-slot";

/*
 * The Branding studio's form logic (ACA-2644, board BrandStudio), pure: which fields the draft has
 * changed (the save bar's "3 unsaved changes"), what a failed save means for the person, the crest
 * file limits ("SVG or PNG, up to 2 MB"), the tabs and the "Starts in" choices. The editor only draws it.
 */

/** The three tabs of the Branding page, in the board's order (`?tab=`). */
export type StudioTab = "look" | "preview" | "address";
export const STUDIO_TABS: readonly StudioTab[] = ["look", "preview", "address"];

/** "Starts in": the theme a new member's console and apps open in. */
export const STARTS_IN: readonly ModePreference[] = ["light", "dark", "system"];

/** The saved fields, one per thing the person can change (the logo counts per slot). */
export type BrandField =
  | "logo.light"
  | "logo.dark"
  | "favicon"
  | "primary"
  | "accent"
  | "fontId"
  | "radius"
  | "defaultMode"
  | "allowUserMode";

const read = (t: TenantThemeInput, f: BrandField): string | boolean | null => {
  switch (f) {
    case "logo.light":
      return t.logo.light;
    case "logo.dark":
      return t.logo.dark;
    case "favicon":
      return t.favicon;
    case "primary":
      return t.primary;
    case "accent":
      return t.accent;
    case "fontId":
      return t.fontId;
    case "radius":
      return t.radius;
    case "defaultMode":
      return t.defaultMode;
    case "allowUserMode":
      return t.allowUserMode;
  }
};

const FIELDS: readonly BrandField[] = [
  "logo.light",
  "logo.dark",
  "favicon",
  "primary",
  "accent",
  "fontId",
  "radius",
  "defaultMode",
  "allowUserMode",
];

/** A colour compares by value, whatever its case ("#0E7C66" is "#0e7c66"). */
const norm = (v: string | boolean | null) => (typeof v === "string" ? v.trim().toLowerCase() : v);

/** The fields the draft changed from what is saved, in a fixed order. */
export function changedFields(saved: TenantThemeInput, draft: TenantThemeInput): BrandField[] {
  return FIELDS.filter((f) => norm(read(saved, f)) !== norm(read(draft, f)));
}

const FINDING_CODES: readonly FindingCode[] = [
  "BRAND_TENANT_STATUS_SHIFTED",
  "BRAND_TENANT_FONT_UNKNOWN",
  "BRAND_TENANT_COLOR_INVALID",
  "BRAND_TENANT_RADIUS_INVALID",
  "BRAND_TENANT_MODE_INVALID",
  "BRAND_TENANT_LOGO_INVALID",
  "BRAND_TENANT_LINK_DERIVED",
  "CONTRAST_ADJUSTED",
  "CONTRAST_UNRESOLVABLE",
];
const SUBJECTS: readonly string[] = [
  "primary",
  "accent",
  "fontId",
  "radius",
  "defaultMode",
  "logo",
  "favicon",
  "preset",
];

const isFindingCode = (s: string): s is FindingCode => FINDING_CODES.some((c) => c === s);
const isFindingSubject = (s: string): s is FindingSubject =>
  SUBJECTS.includes(s) || s.startsWith("token:");

export type ServerFinding = Pick<Finding, "code" | "subject">;

/**
 * What a failed save means. `fields`: the server named the controls (shown beside each, the draft
 * kept); `aborted`: the brand changed elsewhere since the page loaded, so the page must be reloaded;
 * `failed`: anything else, with the server's own words when it sent any.
 */
export type SaveFailure =
  | { kind: "fields"; findings: ServerFinding[] }
  | { kind: "aborted" }
  | { kind: "failed"; message: string | null };

export function saveFailure(e: unknown): SaveFailure {
  if (isApiError(e, "aborted")) return { kind: "aborted" };
  if (isApiError(e, "invalid_argument")) {
    const findings = e.details.flatMap((d) =>
      isFindingCode(d.message) && isFindingSubject(d.field)
        ? [{ code: d.message, subject: d.field }]
        : [],
    );
    if (findings.length) return { kind: "fields", findings };
  }
  return { kind: "failed", message: isApiError(e) && e.message ? e.message : null };
}

/** The crest's own limit: smaller than the service's 10 MB, so the file stays quick everywhere. */
export const CREST_MAX_BYTES = 2 * 1024 * 1024;

/** The types a crest slot takes (SVG only while `branding.svgLogo` is on). */
export const crestAccept = (svg: boolean): readonly string[] =>
  svg ? LOGO_ACCEPT_SVG : LOGO_ACCEPT;

/** Why a picked file can't be a crest (`type`, `size`, `empty`, `name`), or null when it can. */
export function crestProblem(
  file: { name: string; type: string; size: number },
  svg: boolean,
): UploadRejection | null {
  return checkUploadFile(file, {
    accept: crestAccept(svg),
    maxSizeBytes: CREST_MAX_BYTES,
    allowSvg: svg,
  });
}
