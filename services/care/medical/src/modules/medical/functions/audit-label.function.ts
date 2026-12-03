/**
 * @file audit-label.function.ts
 * @description ACA-4003: the audit label of a clinical record is neutral. An injury's own label
 * is its diagnosis and a clearance's kind is medical detail: neither is ever a `target.label` (a
 * reader with `audit.view` but not `audit.reveal_special` could read and search it). The record
 * id is the target id; the values, where kept, sit in the special-category diff.
 *
 * Purpose: the one place the medical service names its audit targets.
 * Boundary: constants only; `@academorix/audit` also masks these labels on read (old rows too).
 * Runtime: the medical service.
 * Governing contract: services/care/medical/AGENTS.md (audit labels), AGENTS.md PII audit row.
 */

/** The `target.label` of a medical write's audit entry, by target type. */
export const NEUTRAL_AUDIT_LABEL = {
  injury: "Injury record",
  clearance: "Clearance record",
} as const satisfies Record<"injury" | "clearance", string>;
