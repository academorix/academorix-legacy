// Package family detection shared by check-package-shape and structure-inventory (ADR 0010, structure-v2 plan).
// Works for today's flat packages/<name> and the future packages/<family>/<name>.
export const FIGENTRA = [
  "analytics",
  "audit",
  "backend-kit",
  "collaboration",
  "db",
  "forms",
  "i18n",
  "iam",
  "identity",
  "settings",
  "tenancy",
  "theming",
];
export const ACADEMORIX = ["api", "brand", "domain", "emails", "footbar", "iam"];

/** "figentra" | "academorix" | null for a repo-relative package dir like packages/iam or packages/figentra/iam. */
export function familyOf(relDir) {
  const parts = relDir.split("/");
  if (parts[0] !== "packages") return null;
  if (parts[1] === "figentra" || parts[1] === "academorix") return parts[1];
  if (FIGENTRA.includes(parts[1])) return "figentra";
  if (ACADEMORIX.includes(parts[1])) return "academorix";
  return null;
}

/**
 * True for @academorix/<name> specifiers that belong to the academorix family. `iam` is the
 * product's bound catalog (packages/academorix/iam); its factory is `iam-core` (figentra).
 */
export function isAcademorixSpecifier(spec) {
  const m = /^@academorix\/([^/]+)/.exec(spec);
  return !!m && (ACADEMORIX.includes(m[1]) || m[1].startsWith("domain-"));
}

/** Product literals in source text: bare `academorix` (not the @academorix/ scope) or brand URLs. */
export function productLiterals(text) {
  const stripped = text.replace(/@academorix\//g, "@scope/");
  return [...stripped.matchAll(/academorix(?:\.[a-z]{2,})?/gi)].map((m) => m[0]);
}
