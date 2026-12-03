/**
 * Field classification: what a changed field is, so the diff can be masked for
 * readers who may see *that* something changed but not the value.
 *
 * - `special` — special-category data (medical, safeguarding, identity documents).
 * - `pii`     — directly identifying contact data (phone, email, date of birth, address).
 * - `internal`/`public` — shown to anyone who can read the audit log.
 *
 * A target type can force a floor (every field of a medical card is `special`);
 * field-name rules then raise individual fields. The highest class wins.
 */
import type { AuditTargetType } from "../log/actions";

export type FieldClass = "public" | "internal" | "pii" | "special";

const RANK: Record<FieldClass, number> = { public: 0, internal: 1, pii: 2, special: 3 };

export const FIELD_CLASS_LABELS: Record<FieldClass, string> = {
  public: "Public",
  internal: "Internal",
  pii: "Personal data",
  special: "Special category",
};

export interface FieldRule {
  /** Matched against the last segment of a dotted path, case-insensitive. */
  match: RegExp;
  class: FieldClass;
}

export interface FieldClassification {
  /** The minimum class for every field of a target type. */
  targets: Partial<Record<AuditTargetType, FieldClass>>;
  fields: readonly FieldRule[];
  /**
   * ACA-4003: the class of a target type's human label (`target.label`). Absent = public (the
   * label is shown to every reader of the log). A medical record's label is special category:
   * an injury's label was its diagnosis, so it is masked like any special value and never
   * matched by a text search for a reader who may not see it.
   */
  labels?: Partial<Record<AuditTargetType, FieldClass>>;
}

export function defineFieldClassification(c: FieldClassification): FieldClassification {
  return c;
}

export const DEFAULT_CLASSIFICATION = defineFieldClassification({
  targets: {
    medical_card: "special",
    safeguarding_case: "special",
    document: "special",
    incident: "special",
    pickup_person: "pii",
    visitor: "pii",
    // agent-care: message content is personal; medical records are special category.
    message: "pii",
    message_thread: "pii",
    signature_request: "pii",
    medical_profile: "special",
    clearance: "special",
    injury: "special",
  },
  fields: [
    {
      match:
        /^(allerg\w*|conditions?|medications?|medical\w*|diagnos\w*|bloodType|injur\w*|notes?Medical|documentNumber|idNumber|passport\w*|disclosure|concern\w*|allegation\w*)$/i,
      class: "special",
    },
    {
      match: /^(phone\w*|mobile|email\w*|dateOfBirth|dob|birth\w*|address\w*|postcode|photo\w*)$/i,
      class: "pii",
    },
    // staff bank details (payroll)
    { match: /^(iban|routingCode|wpsPersonId|accountName|bank)$/i, class: "pii" },
    { match: /^(version|updatedAt|createdAt|id)$/i, class: "internal" },
  ],
  // ACA-4003: medical targets (the card, the profile with its clinical notes and scans, a
  // clearance, an injury). New writers put a neutral label there ("Injury record"); an old event
  // may still carry a diagnosis, so the label is masked on every read, whatever it says.
  // ACA-4009: an incident report's label is its kind ("injury", "illness", ...), health data about
  // a child, so it is masked like a medical label without `audit.reveal_special`.
  labels: {
    medical_card: "special",
    medical_profile: "special",
    clearance: "special",
    injury: "special",
    incident: "special",
  },
});

export function maxClass(a: FieldClass, b: FieldClass): FieldClass {
  return RANK[a] >= RANK[b] ? a : b;
}

export function classifyField(
  targetType: AuditTargetType,
  path: string,
  c: FieldClassification = DEFAULT_CLASSIFICATION,
): FieldClass {
  let cls: FieldClass = c.targets[targetType] ?? "public";
  // Every segment counts: `emergencyContacts.0.phone` is pii via `phone`,
  // `medical.allergies` is special via `medical`.
  for (const seg of path.split(".")) {
    for (const rule of c.fields) if (rule.match.test(seg)) cls = maxClass(cls, rule.class);
  }
  return cls;
}

export function classRank(c: FieldClass): number {
  return RANK[c];
}

/** The class of a target's label (ACA-4003): `public` unless the classification raises it. */
export function labelClass(
  targetType: AuditTargetType,
  c: FieldClassification = DEFAULT_CLASSIFICATION,
): FieldClass {
  return c.labels?.[targetType] ?? "public";
}

/** The target types whose label is special category (the server's search leaves them out). */
export function specialLabelTargets(
  c: FieldClassification = DEFAULT_CLASSIFICATION,
): AuditTargetType[] {
  return (Object.keys(c.labels ?? {}) as AuditTargetType[]).filter(
    (t) => c.labels?.[t] === "special",
  );
}
