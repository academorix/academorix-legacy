/*
 * The one prefix rule of `tenantValuesInternal` (./internal.ts): pure, so a consuming service's test can hold its own
 * prefix to the rule the endpoint enforces without Encore (ACA-1501 r2).
 */

/**
 * Whether `prefix` is a module prefix such as `marketing.`: one lowercase-first segment and its dot. A longer prefix such
 * as `facilities.hire.` is refused; a reader takes the whole module and picks its keys from the entries.
 */
export function isModulePrefix(prefix: string): boolean {
  return /^[a-z][a-zA-Z0-9]*\.$/.test(prefix);
}
