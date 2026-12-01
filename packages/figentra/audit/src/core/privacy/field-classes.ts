/**
 * Data classes of entity fields (platform foundations F7, wave 1: data and a report).
 *
 * Each service with a side file `field-classes.ts` beside its `entities.ts` says what every
 * field of every entity is:
 *
 * - `public`    safe to show to anyone who can read the record.
 * - `internal`  operational data: ids, states, timestamps, versions, counts.
 * - `personal`  identifies or describes a person (name, phone, email, a note about someone).
 * - `special`   special-category data (medical, safeguarding, message content, clinical notes).
 * - `secret`    a credential, token, code hash or key: never shown, never returned.
 *
 * Nothing reads these tables at run time yet. `packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs` collects them
 * into `apps/academorix/docs/src/internal/privacy/field-classes.json`, and a report-only check compares them with today's
 * audit classification (`classification.ts`), the account exports, the erasure handlers and the
 * AI allow-lists. Wave 3 lets the table drive those four behaviours, each behind an owner yes.
 *
 * The side file is read by the TypeScript parser, not run: keep its shape literal.
 *
 *   export const FIELD_CLASSES = defineFieldClasses({
 *     BookingRow: { customerName: "personal", status: "internal" },
 *   });
 *
 * The entity key is the `name` given to `defineEntity`; the field key is the property name.
 */
import type { FieldClass as AuditFieldClass } from "./classification";

export const DATA_CLASSES = ["public", "internal", "personal", "special", "secret"] as const;

export type FieldClass = (typeof DATA_CLASSES)[number];

/** One entity: field name -> class. */
export type EntityFieldClasses = Readonly<Record<string, FieldClass>>;

/** One service: entity name -> its fields. */
export type FieldClassTable = Readonly<Record<string, EntityFieldClasses>>;

export function isFieldClass(v: unknown): v is FieldClass {
  return typeof v === "string" && (DATA_CLASSES as readonly string[]).includes(v);
}

/**
 * Declare a service's field classes. Returns the table unchanged, and throws on a class that is
 * not one of the five, so a typo cannot slip past a loose type.
 */
export function defineFieldClasses<const T extends FieldClassTable>(table: T): T {
  for (const [entity, fields] of Object.entries(table))
    for (const [field, cls] of Object.entries(fields))
      if (!isFieldClass(cls))
        throw new TypeError(
          `field class of ${entity}.${field} is "${String(cls)}", not one of ${DATA_CLASSES.join(", ")}`,
        );
  return table;
}

/**
 * The audit classification a data class stands for today. The audit log has four classes and
 * masks `pii` and `special` for readers without a reveal permission. A `secret` maps to
 * `special`, the strictest class the audit log has.
 */
export function auditClassOf(c: FieldClass): AuditFieldClass {
  switch (c) {
    case "public":
      return "public";
    case "internal":
      return "internal";
    case "personal":
      return "pii";
    case "special":
    case "secret":
      return "special";
  }
}
