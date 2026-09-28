/**
 * The typed audit action catalog. `defineAuditActions()` is the factory; the
 * Academorix catalog below is its one definition. An action names what happened
 * (`invoice.refunded`), the kind of record it touches and how long its events
 * are kept — so a writer cannot invent an action string the viewer, the
 * retention sweep or the redaction rules don't know about.
 */
import type { RetentionClass } from "./retention";

/** The kinds of record an audit event can point at. */
export type AuditTargetType =
  | "athlete"
  | "guardian_link"
  | "document"
  | "enrollment"
  | "transfer"
  | "consent"
  | "invoice"
  | "order"
  | "refund"
  | "return"
  | "dispute"
  | "case"
  | "wallet"
  | "discount"
  | "payment_plan"
  | "payment_method"
  | "season"
  | "registration_window"
  | "age_rule"
  | "branch"
  | "scope"
  | "sport"
  | "settings"
  | "medical_card"
  | "pickup_person"
  | "incident"
  | "safeguarding_case"
  | "credential"
  | "policy"
  | "emergency";

export const AUDIT_TARGET_LABELS: Record<AuditTargetType, string> = {
  athlete: "Athlete",
  guardian_link: "Guardian link",
  document: "Document",
  enrollment: "Enrollment",
  transfer: "Transfer",
  consent: "Consent",
  invoice: "Invoice",
  order: "Order",
  refund: "Refund",
  return: "Return",
  dispute: "Dispute",
  case: "Case",
  wallet: "Wallet",
  discount: "Discount",
  payment_plan: "Payment plan",
  payment_method: "Payment method",
  season: "Season",
  registration_window: "Registration window",
  age_rule: "Age rule",
  branch: "Branch",
  scope: "Scope",
  sport: "Sport",
  settings: "Settings",
  medical_card: "Medical card",
  pickup_person: "Pickup person",
  incident: "Incident report",
  safeguarding_case: "Safeguarding record",
  credential: "Staff credential",
  policy: "Policy",
  emergency: "Emergency broadcast",
};

/** Which area of the product an action belongs to (the viewer's module filter). */
export type AuditModule = "athletes" | "billing" | "structure" | "safety" | "settings" | "access";

/** `view` actions are reads of sensitive records — they feed the access log. */
export type AuditVerb = "create" | "update" | "delete" | "transition" | "view" | "export";

export interface AuditActionSpec {
  label: string;
  module: AuditModule;
  target: AuditTargetType;
  verb: AuditVerb;
  retention: RetentionClass;
}

/**
 * Freeze a catalog and keep its keys as a literal union: `keyof typeof catalog`
 * is the `AuditAction` type every writer is checked against.
 */
export function defineAuditActions<const T extends Record<string, AuditActionSpec>>(
  catalog: T,
): Readonly<T> {
  for (const [key, spec] of Object.entries(catalog)) {
    if (!/^[a-z_]+\.[a-z_]+$/.test(key))
      throw new Error(`Audit action "${key}" must be "<noun>.<past_tense_verb>"`);
    if (!spec.label.trim()) throw new Error(`Audit action "${key}" needs a label`);
  }
  return Object.freeze(catalog);
}

const a = (
  label: string,
  module: AuditModule,
  target: AuditTargetType,
  verb: AuditVerb,
  retention: RetentionClass = "standard",
): AuditActionSpec => ({ label, module, target, verb, retention });

export const AUDIT_ACTIONS = defineAuditActions({
  // athletes
  "athlete.created": a("Athlete registered", "athletes", "athlete", "create"),
  "athlete.updated": a("Athlete updated", "athletes", "athlete", "update"),
  "athlete.status_changed": a("Athlete status changed", "athletes", "athlete", "transition"),
  "athlete.imported": a("Athletes imported", "athletes", "athlete", "create"),
  "guardian_link.saved": a("Guardian link saved", "athletes", "guardian_link", "update"),
  "guardian_link.removed": a("Guardian link removed", "athletes", "guardian_link", "delete"),
  "consent.changed": a("Consents changed", "athletes", "consent", "update"),
  "document.added": a("Document added", "athletes", "document", "create"),
  "document.updated": a("Document updated", "athletes", "document", "update"),
  "document.verified": a("Document verified", "athletes", "document", "transition"),
  "enrollment.created": a("Enrolled", "athletes", "enrollment", "create"),
  "enrollment.ended": a("Enrollment ended", "athletes", "enrollment", "transition"),
  "transfer.requested": a("Transfer requested", "athletes", "transfer", "create"),
  "transfer.decided": a("Transfer decided", "athletes", "transfer", "transition"),
  "transfer.completed": a("Transfer completed", "athletes", "transfer", "transition"),
  // billing / commerce
  "invoice.paid": a("Invoice paid", "billing", "invoice", "transition", "financial"),
  "order.created": a("Order created", "billing", "order", "create", "financial"),
  "order.transitioned": a("Order status changed", "billing", "order", "transition", "financial"),
  "refund.issued": a("Refund issued", "billing", "refund", "create", "financial"),
  "refund.requested": a("Refund requested", "billing", "refund", "create", "financial"),
  "refund.decided": a("Refund decided", "billing", "refund", "transition", "financial"),
  "wallet.adjusted": a("Wallet adjusted", "billing", "wallet", "update", "financial"),
  "discount.saved": a("Discount saved", "billing", "discount", "update", "financial"),
  "payment_plan.created": a(
    "Payment plan created",
    "billing",
    "payment_plan",
    "create",
    "financial",
  ),
  "payment_plan.cancelled": a(
    "Payment plan cancelled",
    "billing",
    "payment_plan",
    "transition",
    "financial",
  ),
  "dispute.accepted": a("Dispute accepted", "billing", "dispute", "transition", "financial"),
  // structure / seasons
  "season.created": a("Season created", "structure", "season", "create"),
  "season.status_changed": a("Season status changed", "structure", "season", "transition"),
  "season.rolled_over": a("Season rolled over", "structure", "season", "create"),
  "registration_window.saved": a(
    "Registration window saved",
    "structure",
    "registration_window",
    "update",
  ),
  "age_rule.saved": a("Age rule saved", "structure", "age_rule", "update"),
  "branch.saved": a("Branch saved", "structure", "branch", "update"),
  "scope.saved": a("Scope node saved", "structure", "scope", "update"),
  "sport.toggled": a("Sport enabled / disabled", "structure", "sport", "update"),
  // safety
  "medical_card.updated": a(
    "Medical card updated",
    "safety",
    "medical_card",
    "update",
    "safeguarding",
  ),
  "pickup_person.saved": a(
    "Pickup person saved",
    "safety",
    "pickup_person",
    "update",
    "safeguarding",
  ),
  "pickup_person.revoked": a(
    "Pickup person revoked",
    "safety",
    "pickup_person",
    "transition",
    "safeguarding",
  ),
  "incident.reported": a("Incident reported", "safety", "incident", "create", "safeguarding"),
  "safeguarding_case.raised": a(
    "Concern raised",
    "safety",
    "safeguarding_case",
    "create",
    "safeguarding",
  ),
  "safeguarding_case.updated": a(
    "Safeguarding record updated",
    "safety",
    "safeguarding_case",
    "update",
    "safeguarding",
  ),
  "credential.saved": a("Staff credential saved", "safety", "credential", "update"),
  "emergency.sent": a("Emergency broadcast sent", "safety", "emergency", "create", "safeguarding"),
  // settings
  "settings.updated": a("Settings changed", "settings", "settings", "update"),
  "policy.updated": a("Policy changed", "settings", "policy", "update"),
  "sport.terminology_changed": a("Sport terminology changed", "settings", "sport", "update"),
  // access (reads of sensitive records — the "who viewed" projection)
  "record.viewed": a("Record viewed", "access", "athlete", "view", "access"),
  "record.exported": a("Record exported", "access", "athlete", "export", "access"),
});

export type AuditAction = keyof typeof AUDIT_ACTIONS;

export const AUDIT_MODULE_LABELS: Record<AuditModule, string> = {
  athletes: "Athletes",
  billing: "Billing",
  structure: "Structure & seasons",
  safety: "Safety",
  settings: "Settings",
  access: "Access",
};

export function isAuditAction(value: string): value is AuditAction {
  return Object.prototype.hasOwnProperty.call(AUDIT_ACTIONS, value);
}

export function auditAction(action: AuditAction): AuditActionSpec {
  return AUDIT_ACTIONS[action];
}
