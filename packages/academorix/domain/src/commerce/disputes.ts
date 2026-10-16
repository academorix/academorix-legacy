import type { Id, Iso } from "../ids";
import type { Money } from "../billing";
import type { CaseId, DisputeId, OrderId } from "./ids";

/*
 * Two different things:
 *   Dispute         a card chargeback raised through Stripe — we answer with evidence
 *                   before the network's deadline or lose by default.
 *   ResolutionCase  an internal complaint from a family (billing, session quality…),
 *                   with an SLA, an assignee, notes and an outcome.
 */

export type DisputeReason =
  | "fraudulent"
  | "duplicate"
  | "product_not_received"
  | "subscription_canceled"
  | "unrecognized"
  | "general";

export type DisputeStatus = "needs_response" | "under_review" | "won" | "lost" | "accepted";

export const DISPUTE_REASON_LABELS: Record<DisputeReason, string> = {
  fraudulent: "Fraudulent",
  duplicate: "Duplicate",
  product_not_received: "Service not received",
  subscription_canceled: "Membership cancelled",
  unrecognized: "Unrecognised",
  general: "General",
};

export type EvidenceKind =
  | "receipt"
  | "attendance_record"
  | "customer_communication"
  | "cancellation_policy"
  | "service_documentation"
  | "other";

/**
 * One piece of evidence as the API shows it: a FILE (a platform/files upload with purpose
 * `dispute_evidence`, `fileId`) or a written STATEMENT (`text`). Evidence recorded before files
 * existed carries neither; it still shows, but isn't sent to the card network.
 */
export interface DisputeEvidence {
  /** Stable id within the dispute (`removeDisputeEvidence`); older items answer `legacy-<index>`. */
  id: string;
  kind: EvidenceKind;
  name: string;
  addedAt: Iso;
  addedByUserId: Id<"user">;
  /** The uploaded file (`fil_…`); null for a written statement. */
  fileId: Id<"file"> | null;
  mime: string | null;
  sizeBytes: number | null;
  /** A written statement (staff-entered; may name the family). Null for a file. */
  text: string | null;
}

/** Evidence as stored: older rows lack the id and the file / text fields. */
export type StoredDisputeEvidence = Pick<
  DisputeEvidence,
  "kind" | "name" | "addedAt" | "addedByUserId"
> &
  Partial<Pick<DisputeEvidence, "id" | "fileId" | "mime" | "sizeBytes" | "text">> & {
    /** Stripe's File id (`file_…`) once uploaded with the submission (server-side only). */
    providerFileRef?: string | null;
  };

/** The id an evidence item answers to (older items had none: their position). */
export const evidenceId = (e: { id?: string }, index: number): string =>
  e.id ?? `legacy-${index}`;

/** Stripe's limits for dispute evidence (https://docs.stripe.com/disputes/responding). */
export const DISPUTE_EVIDENCE_LIMITS = {
  /** Characters per text field. */
  textChars: 20_000,
  /** Combined size of every evidence file (4.5 MB). */
  totalFileBytes: 4_718_592,
  /** File types Stripe accepts for `purpose=dispute_evidence`. */
  mimes: ["application/pdf", "image/jpeg", "image/png"] as readonly string[],
  nameChars: 120,
} as const;

/**
 * Where each kind of evidence goes in Stripe's `evidence` hash: a file field and a text field.
 * Stripe takes one file per file field; a second file of a kind goes to `uncategorized_file`.
 */
export const STRIPE_EVIDENCE_FIELDS: Record<EvidenceKind, { file: string; text: string }> = {
  receipt: { file: "receipt", text: "uncategorized_text" },
  attendance_record: { file: "service_documentation", text: "access_activity_log" },
  customer_communication: { file: "customer_communication", text: "uncategorized_text" },
  cancellation_policy: { file: "cancellation_policy", text: "cancellation_policy_disclosure" },
  service_documentation: { file: "service_documentation", text: "product_description" },
  other: { file: "uncategorized_file", text: "uncategorized_text" },
};

export type DisputeEvidencePlan =
  | {
      ok: true;
      /** Text field → the statements of that field, joined. */
      text: Record<string, string>;
      /** File field → the evidence item whose file fills it. */
      files: { field: string; evidenceId: string; fileId: Id<"file"> }[];
    }
  | { ok: false; blocker: string };

/**
 * How the dispute's evidence maps onto Stripe's `evidence` hash, or why it can't be sent: no
 * file or statement at all, two files competing for one field with `uncategorized_file` taken, a
 * file type Stripe refuses, the files over 4.5 MB together, or a text field over 20,000 chars.
 */
export function disputeEvidencePlan(
  evidence: readonly StoredDisputeEvidence[],
): DisputeEvidencePlan {
  const text: Record<string, string[]> = {};
  const files: { field: string; evidenceId: string; fileId: Id<"file"> }[] = [];
  const taken = new Set<string>();
  let bytes = 0;
  let content = 0;
  for (const [i, e] of evidence.entries()) {
    const target = STRIPE_EVIDENCE_FIELDS[e.kind] ?? STRIPE_EVIDENCE_FIELDS.other;
    if (e.fileId) {
      content += 1;
      if (e.mime && !DISPUTE_EVIDENCE_LIMITS.mimes.includes(e.mime))
        return { ok: false, blocker: `"${e.name}" must be a PDF, JPEG or PNG for the card network` };
      bytes += e.sizeBytes ?? 0;
      const field = !taken.has(target.file)
        ? target.file
        : !taken.has("uncategorized_file")
          ? "uncategorized_file"
          : null;
      if (!field)
        return {
          ok: false,
          blocker: `Stripe takes one file per kind: remove a file or combine "${e.name}" into one PDF`,
        };
      taken.add(field);
      files.push({ field, evidenceId: evidenceId(e, i), fileId: e.fileId });
    } else if (e.text && e.text.trim()) {
      content += 1;
      (text[target.text] ??= []).push(e.text.trim());
    }
  }
  if (content === 0) return { ok: false, blocker: "Add at least one file or written statement" };
  if (bytes > DISPUTE_EVIDENCE_LIMITS.totalFileBytes)
    return { ok: false, blocker: "The evidence files are over 4.5 MB together: remove or shrink one" };
  const joined: Record<string, string> = {};
  for (const [field, parts] of Object.entries(text)) {
    const v = parts.join("\n\n");
    if (v.length > DISPUTE_EVIDENCE_LIMITS.textChars)
      return {
        ok: false,
        blocker: `The written statements for ${field.replace(/_/g, " ")} are over ${DISPUTE_EVIDENCE_LIMITS.textChars.toLocaleString("en")} characters together`,
      };
    joined[field] = v;
  }
  return { ok: true, text: joined, files };
}

/** Why a new piece of evidence is refused, or null: a name, and exactly one of a file or a text. */
export function evidenceInputBlocker(input: {
  name: string;
  fileId?: string | null;
  text?: string | null;
}): string | null {
  const name = input.name.trim();
  if (name.length < 3 || name.length > DISPUTE_EVIDENCE_LIMITS.nameChars)
    return `Name the evidence (3–${DISPUTE_EVIDENCE_LIMITS.nameChars} characters)`;
  const hasFile = !!input.fileId;
  const hasText = !!input.text && input.text.trim().length > 0;
  if (hasFile === hasText) return "Add either a file or a written statement";
  if (hasText && input.text!.trim().length > DISPUTE_EVIDENCE_LIMITS.textChars)
    return `A statement is at most ${DISPUTE_EVIDENCE_LIMITS.textChars.toLocaleString("en")} characters`;
  return null;
}

/**
 * Stripe's dispute status → ours. `warning_*` statuses are inquiries (no money moved yet);
 * `warning_closed` ends one without a chargeback, which for the academy is a win.
 */
export function disputeStatusFromStripe(s: string | null | undefined): DisputeStatus | null {
  switch (s) {
    case "needs_response":
    case "warning_needs_response":
      return "needs_response";
    case "under_review":
    case "warning_under_review":
      return "under_review";
    case "won":
    case "warning_closed":
      return "won";
    case "lost":
      return "lost";
    default:
      return null;
  }
}

export interface Dispute {
  id: DisputeId;
  /** Stripe dispute reference (`dp_…`). */
  providerRef: string;
  orderId: OrderId | null;
  invoiceId: Id<"invoice"> | null;
  payerUserId: Id<"user">;
  amount: Money;
  reason: DisputeReason;
  status: DisputeStatus;
  openedAt: Iso;
  evidenceDueBy: Iso;
  evidence: readonly DisputeEvidence[];
  submittedAt: Iso | null;
  closedAt: Iso | null;
}

const DISPUTE_TRANSITIONS: Record<DisputeStatus, readonly DisputeStatus[]> = {
  needs_response: ["under_review", "accepted", "lost"],
  under_review: ["won", "lost"],
  won: [],
  lost: [],
  accepted: [],
};

export const canTransitionDispute = (from: DisputeStatus, to: DisputeStatus) =>
  DISPUTE_TRANSITIONS[from].includes(to);

/** Evidence the network weighs most for each reason — shown as a checklist. */
export const RECOMMENDED_EVIDENCE: Record<DisputeReason, readonly EvidenceKind[]> = {
  fraudulent: ["receipt", "customer_communication", "attendance_record"],
  duplicate: ["receipt", "service_documentation"],
  product_not_received: ["attendance_record", "service_documentation", "receipt"],
  subscription_canceled: ["cancellation_policy", "customer_communication", "receipt"],
  unrecognized: ["receipt", "customer_communication"],
  general: ["receipt", "service_documentation"],
};

export interface DisputeDeadline {
  hoursLeft: number;
  overdue: boolean;
  urgency: "ok" | "soon" | "urgent" | "overdue" | "closed";
}

export function disputeDeadline(
  d: Pick<Dispute, "status" | "evidenceDueBy">,
  now: Date,
): DisputeDeadline {
  const hoursLeft = Math.floor((Date.parse(d.evidenceDueBy) - now.getTime()) / 3_600_000);
  if (d.status !== "needs_response") return { hoursLeft, overdue: false, urgency: "closed" };
  if (hoursLeft < 0) return { hoursLeft, overdue: true, urgency: "overdue" };
  return {
    hoursLeft,
    overdue: false,
    urgency: hoursLeft <= 48 ? "urgent" : hoursLeft <= 120 ? "soon" : "ok",
  };
}

/** Why evidence can't be submitted yet, or null. */
export function disputeSubmitBlocker(
  d: Pick<Dispute, "status" | "evidenceDueBy"> & { evidence: readonly StoredDisputeEvidence[] },
  now: Date,
): string | null {
  if (d.status !== "needs_response") return "This dispute isn't awaiting a response";
  if (Date.parse(d.evidenceDueBy) < now.getTime()) return "The evidence deadline has passed";
  if (d.evidence.length === 0) return "Add at least one piece of evidence";
  const plan = disputeEvidencePlan(d.evidence);
  return plan.ok ? null : plan.blocker;
}

// --- resolution cases -------------------------------------------------------------------------

export type CaseCategory =
  | "billing"
  | "session_quality"
  | "coach_conduct"
  | "facilities"
  | "scheduling"
  | "other";
export type CasePriority = "low" | "normal" | "high";
export type CaseStatus = "open" | "in_progress" | "awaiting_family" | "resolved" | "closed";
export type CaseOutcomeKind = "credit" | "refund" | "no_action" | "other";

export const CASE_CATEGORY_LABELS: Record<CaseCategory, string> = {
  billing: "Billing",
  session_quality: "Session quality",
  coach_conduct: "Coach conduct",
  facilities: "Facilities",
  scheduling: "Scheduling",
  other: "Other",
};

/** First-response-to-resolution SLA, hours, by priority. */
export const CASE_SLA_HOURS: Record<CasePriority, number> = { high: 24, normal: 72, low: 120 };

export interface CaseNote {
  at: Iso;
  byUserId: Id<"user">;
  body: string;
  /** Internal notes are staff-only; the family never sees them. */
  internal: boolean;
}

export interface CaseOutcome {
  kind: CaseOutcomeKind;
  amount: Money | null;
  summary: string;
}

export interface ResolutionCase {
  id: CaseId;
  number: string;
  payerUserId: Id<"user">;
  athleteId: Id<"athlete"> | null;
  orderId: OrderId | null;
  category: CaseCategory;
  priority: CasePriority;
  subject: string;
  description: string;
  status: CaseStatus;
  openedAt: Iso;
  slaDueAt: Iso;
  assigneeUserId: Id<"user"> | null;
  notes: readonly CaseNote[];
  outcome: CaseOutcome | null;
  resolvedAt: Iso | null;
}

const CASE_TRANSITIONS: Record<CaseStatus, readonly CaseStatus[]> = {
  open: ["in_progress", "awaiting_family", "resolved"],
  in_progress: ["awaiting_family", "resolved"],
  awaiting_family: ["in_progress", "resolved"],
  resolved: ["closed", "in_progress"],
  closed: [],
};

export const nextCaseStatuses = (s: CaseStatus): readonly CaseStatus[] => CASE_TRANSITIONS[s];
export const canTransitionCase = (from: CaseStatus, to: CaseStatus) =>
  CASE_TRANSITIONS[from].includes(to);

/** Billing and conduct complaints start high; the rest normal. */
export function defaultCasePriority(category: CaseCategory): CasePriority {
  return category === "coach_conduct" || category === "billing" ? "high" : "normal";
}

export function caseSlaDue(openedAt: Iso, priority: CasePriority): Iso {
  return new Date(Date.parse(openedAt) + CASE_SLA_HOURS[priority] * 3_600_000).toISOString();
}

export interface CaseSla {
  dueAt: Iso;
  hoursLeft: number;
  breached: boolean;
  state: "met" | "on_track" | "at_risk" | "breached";
}

export function caseSla(
  c: Pick<ResolutionCase, "status" | "slaDueAt" | "resolvedAt">,
  now: Date,
): CaseSla {
  const due = Date.parse(c.slaDueAt);
  if (c.resolvedAt) {
    const late = Date.parse(c.resolvedAt) > due;
    return { dueAt: c.slaDueAt, hoursLeft: 0, breached: late, state: late ? "breached" : "met" };
  }
  const hoursLeft = Math.floor((due - now.getTime()) / 3_600_000);
  if (hoursLeft < 0) return { dueAt: c.slaDueAt, hoursLeft, breached: true, state: "breached" };
  return {
    dueAt: c.slaDueAt,
    hoursLeft,
    breached: false,
    state: hoursLeft <= 12 ? "at_risk" : "on_track",
  };
}

/** Why a case can't move to `to`, or null. Resolving needs an outcome. */
export function caseTransitionBlocker(
  c: Pick<ResolutionCase, "status">,
  to: CaseStatus,
  outcome: CaseOutcome | null,
): string | null {
  if (!canTransitionCase(c.status, to))
    return `A case can't go from ${c.status.replace(/_/g, " ")} to ${to.replace(/_/g, " ")}`;
  if (to === "resolved") {
    if (!outcome) return "Record an outcome to resolve the case";
    if (
      (outcome.kind === "credit" || outcome.kind === "refund") &&
      !(outcome.amount && outcome.amount.amountMinor > 0)
    )
      return "A credit or refund outcome needs an amount";
    if (outcome.summary.trim().length < 5) return "Summarise the outcome for the family";
  }
  return null;
}
