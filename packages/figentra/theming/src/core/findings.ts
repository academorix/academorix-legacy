/*
 * Findings: structured notes from validation and the contrast gate. Codes are stable (the
 * Branding Page maps them to controls and to message keys `theming.finding.<code>`).
 */

export type FindingCode =
  | "BRAND_TENANT_SEMANTIC_CONFLICT"
  | "BRAND_TENANT_FONT_UNKNOWN"
  | "BRAND_TENANT_COLOR_INVALID"
  | "BRAND_TENANT_RADIUS_INVALID"
  | "BRAND_TENANT_MODE_INVALID"
  | "BRAND_TENANT_LOGO_INVALID"
  | "BRAND_TENANT_LINK_DERIVED"
  | "CONTRAST_ADJUSTED"
  | "CONTRAST_UNRESOLVABLE";

/** Which input field a finding belongs to (the Branding Page shows it beside that control). */
export type FindingSubject =
  | "primary"
  | "accent"
  | "fontId"
  | "radius"
  | "defaultMode"
  | "logo"
  | "favicon"
  | "preset"
  | `token:${string}`;

export interface Finding {
  code: FindingCode;
  subject: FindingSubject;
  severity: "error" | "warning" | "info";
  /** Mode the finding was raised in (contrast findings). */
  mode?: "light" | "dark";
  /** e.g. the semantic colour in conflict, or the required ratio. */
  expected?: string;
  actual?: string;
  resolved: boolean;
}

export abstract class ThemeError extends Error {
  abstract readonly code: `BRAND_TENANT_${string}` | `THEME_${string}`;
}

/** Thrown by `computeTheme` / reported by `validateTenantTheme` for an input that can't be used. */
export class ThemeInputError extends ThemeError {
  readonly code = "BRAND_TENANT_INVALID" as const;
  constructor(readonly findings: readonly Finding[]) {
    super(`invalid tenant theme: ${findings.map((f) => `${f.code}(${f.subject})`).join(", ")}`);
    this.name = "ThemeInputError";
  }
}

/** Thrown (and caught) by a runtime that cannot apply an output. Carries token NAMES only. */
export class RuntimeApplyError extends ThemeError {
  readonly code = "THEME_APPLY_FAILED" as const;
  constructor(readonly tokens: readonly string[]) {
    super(`theme apply failed for: ${tokens.join(", ")}`);
    this.name = "RuntimeApplyError";
  }
}
