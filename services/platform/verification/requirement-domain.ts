import type { AuditInput } from "../../lib/audit";

/*
 * The academy requirement register (ACA-2444, board OpsRequirements), pure: the kinds of document an
 * academy sends, who asked for each, where a requirement stands, what a reviewer's decision does to
 * it, what the academy sees, and the audit facts of an opening and a reveal. No Encore runtime, so
 * every rule here is unit tested (requirement-domain.test.ts).
 *
 * A reference (a trade licence number, a background check reference) is personal data: it is shown
 * masked (last 4) everywhere, returned in full only by an audited reveal with a reason, and never
 * written to an audit record, the operator trail, a log, analytics or a notification.
 */

// Literal unions written out (Encore's parser reads wire types; it can't index a `typeof` tuple).
export type RequirementKind =
  | "trade_licence"
  | "proof_of_address"
  | "background_check"
  | "sms_sender_letter";
export const REQUIREMENT_KINDS: readonly RequirementKind[] = [
  "trade_licence",
  "proof_of_address",
  "background_check",
  "sms_sender_letter",
];

/** Who asked for it: Stripe, the telecom regulator, the academy's safety duty, or Academorix. */
export type RequirementRequester = "stripe" | "telecom_regulator" | "safety" | "academorix";
export const REQUIREMENT_REQUESTERS: readonly RequirementRequester[] = [
  "stripe",
  "telecom_regulator",
  "safety",
  "academorix",
];

/** Who usually asks for each kind (the academy may name another requester when it sends). */
export const DEFAULT_REQUESTER: Record<RequirementKind, RequirementRequester> = {
  trade_licence: "academorix",
  proof_of_address: "stripe",
  background_check: "safety",
  sms_sender_letter: "telecom_regulator",
};

export type RequirementState =
  | "asked"
  | "submitted"
  | "reupload_requested"
  | "approved"
  | "rejected"
  | "escalated";
export const REQUIREMENT_STATES: readonly RequirementState[] = [
  "asked",
  "submitted",
  "reupload_requested",
  "approved",
  "rejected",
  "escalated",
];

/** Waiting for a reviewer: the queue (escalated = the senior reviewers' queue). */
export const AWAITING_REVIEW: readonly RequirementState[] = ["submitted", "escalated"];

/**
 * The academy may send (again): Ops asked for it (`asked`), asked to send again, or rejected and
 * trying once more.
 */
export const OPEN_FOR_UPLOAD: readonly RequirementState[] = [
  "asked",
  "reupload_requested",
  "rejected",
];

/** Open: waiting for the academy or for a reviewer. Ops can't ask again for one of these. */
export const OPEN_STATES: readonly RequirementState[] = [...OPEN_FOR_UPLOAD, ...AWAITING_REVIEW];

/** Who hears that Academorix asked the academy for a document: its owners and admins. */
export const ASK_RECIPIENT_ROLES: readonly string[] = ["owner", "admin"];

/** The owners and admins among an academy's role holders, once each (ids only). */
export function askRecipients(holders: readonly { userId: string; role: string }[]): string[] {
  return [
    ...new Set(holders.filter((h) => ASK_RECIPIENT_ROLES.includes(h.role)).map((h) => h.userId)),
  ];
}

export type RequirementDecision = "approve" | "request_reupload" | "reject" | "escalate";
export const REQUIREMENT_DECISIONS: readonly RequirementDecision[] = [
  "approve",
  "request_reupload",
  "reject",
  "escalate",
];

/** The decisions that close a review (the "Decided" view); escalating only moves it. */
export const DECIDED_ACTIONS: readonly RequirementDecision[] = [
  "approve",
  "request_reupload",
  "reject",
];

/** A document link lives five minutes (the files service's signed GET). */
export const DOCUMENT_LINK_TTL_S = 5 * 60;

/** The reason the academy sees on a rejection or a request to send again. */
export const ACADEMY_REASON_MIN = 10;
export const ACADEMY_REASON_MAX = 500;
/** A reference (licence number …): at most 64 characters of letters, digits and separators. */
export const REFERENCE_MAX = 64;

export const isRequirementKind = (v: unknown): v is RequirementKind =>
  typeof v === "string" && (REQUIREMENT_KINDS as readonly string[]).includes(v);
export const isRequirementRequester = (v: unknown): v is RequirementRequester =>
  typeof v === "string" && (REQUIREMENT_REQUESTERS as readonly string[]).includes(v);
export const isRequirementDecision = (v: unknown): v is RequirementDecision =>
  typeof v === "string" && (REQUIREMENT_DECISIONS as readonly string[]).includes(v);

/** The state a decision moves a requirement to, or null when it does not apply from `from`. */
export function decideRequirement(
  from: RequirementState,
  action: RequirementDecision,
): RequirementState | null {
  if (!AWAITING_REVIEW.includes(from)) return null;
  switch (action) {
    case "approve":
      return "approved";
    case "request_reupload":
      return "reupload_requested";
    case "reject":
      return "rejected";
    case "escalate":
      // Already with a senior reviewer: escalating again changes nothing.
      return from === "escalated" ? null : "escalated";
  }
}

/** Rejecting or asking for a new upload tells the academy why. */
export const needsAcademyReason = (action: RequirementDecision): boolean =>
  action === "reject" || action === "request_reupload";

/** The academy-facing reason, trimmed, or null when it is outside 10–500 characters. */
export function academyReason(raw: string | null | undefined): string | null {
  const r = (raw ?? "").trim();
  return r.length >= ACADEMY_REASON_MIN && r.length <= ACADEMY_REASON_MAX ? r : null;
}

/** A reference, trimmed, or null when empty / malformed (letters, digits, space, - / .). */
export function validReference(raw: string | null | undefined): string | null {
  const r = (raw ?? "").trim();
  if (!r || r.length > REFERENCE_MAX) return null;
  return /^[\p{L}\p{N}][\p{L}\p{N} ./-]*$/u.test(r) ? r : null;
}

/** A reference shorter than this, once compacted, is not looked for in a reason (too common). */
export const REFERENCE_IN_REASON_MIN = 4;

/** Lower case, without whitespace or the separators a reference may use (- / . and space). */
const compactForMatch = (s: string): string =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s./-]+/gu, "");

/**
 * Whether an operator's typed reason carries the reference (CTO condition on the reveal): the
 * reason is kept in the audit record and the operator trail, so it must not be a way to write the
 * value there. Compared without case, whitespace or the separators - / . on both sides, so
 * "cn 9876543210" and "CN/9876-543210" both match "CN-9876543210". A reference of fewer than 4
 * characters once compacted is not looked for.
 */
export function reasonCarriesReference(
  reason: string | null | undefined,
  reference: string | null | undefined,
): boolean {
  if (!reason || !reference) return false;
  const ref = compactForMatch(reference);
  if (ref.length < REFERENCE_IN_REASON_MIN) return false;
  return compactForMatch(reason).includes(ref);
}

/** The masked reference every list shows: the last 4 characters only. */
export function maskReference(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const compact = ref.replace(/\s+/g, "");
  return compact.length <= 4 ? "••••" : `•••• ${compact.slice(-4)}`;
}

/**
 * What the academy sees of a requirement: escalation is internal, so it reads "in review"; a
 * requirement Ops asked for and the academy has not sent yet reads "asked".
 */
export type AcademyRequirementStatus =
  | "asked"
  | "in_review"
  | "reupload_requested"
  | "approved"
  | "rejected";

export function academyStatus(state: RequirementState): AcademyRequirementStatus {
  return state === "submitted" || state === "escalated" ? "in_review" : state;
}

/** The academy sees the reason only while the requirement is rejected or waiting for a new upload. */
export function academyView(r: { state: RequirementState; academyReason: string | null }): {
  status: AcademyRequirementStatus;
  reason: string | null;
} {
  const status = academyStatus(r.state);
  return {
    status,
    reason: status === "rejected" || status === "reupload_requested" ? r.academyReason : null,
  };
}

/** 00:00 UTC of `now`'s day ("Your openings today"). */
export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

interface AuditFacts {
  id: string;
  kind: RequirementKind;
  requester: RequirementRequester;
  rootPath: string;
}

/**
 * The academy's audit record of a reviewer opening a requirement's document (`record.viewed`):
 * who (the actor), the requirement, its kind, the file's opaque id and the reviewer's typed reason.
 * Never a URL (the signed link is a credential), a file name or the contents (CTO 28 Nov).
 */
export function openingAudit(r: AuditFacts, fileId: string, reason: string): AuditInput {
  return {
    action: "record.viewed",
    scopePath: r.rootPath,
    target: { type: "requirement_document", id: r.id, label: r.kind },
    changes: [{ field: "file", after: fileId, class: "internal" }],
    reason,
  };
}

/**
 * The academy's audit record of a reveal: who (the actor), when (the record's time) and the
 * reviewer's reason. NEVER the value: the record names the field revealed, nothing else.
 */
export function revealAudit(r: AuditFacts, reason: string): AuditInput {
  return {
    action: "requirement.reference_revealed",
    scopePath: r.rootPath,
    target: { type: "requirement", id: r.id, label: r.kind },
    changes: [{ field: "reference", after: "revealed", class: "internal" }],
    reason,
  };
}

/**
 * The academy's audit record of a send (`requirement.submitted`): who (the actor), the row, its kind, the
 * state it left, how many documents it holds and which submission it was. A single document's opaque id
 * is kept as ACA-2444 recorded it; whether a reference came with it, never the reference.
 */
export function submittedAudit(
  r: { id: string; kind: string; rootPath: string },
  sent: {
    previousState: string | null;
    attempt: number;
    fileIds: readonly string[];
    referenceSet: boolean;
  },
): AuditInput {
  return {
    action: "requirement.submitted",
    scopePath: r.rootPath,
    target: { type: "requirement", id: r.id, label: r.kind },
    changes: [
      { field: "state", before: sent.previousState, after: "submitted", class: "public" },
      { field: "attempt", after: sent.attempt, class: "public" },
      { field: "documents", after: sent.fileIds.length, class: "public" },
      ...(sent.fileIds.length === 1
        ? [{ field: "file", after: sent.fileIds[0], class: "internal" as const }]
        : []),
      ...(sent.referenceSet
        ? [{ field: "reference", after: "set", class: "internal" as const }]
        : []),
    ],
  };
}

/**
 * The academy's audit record of a reviewer's decision (`requirement.review_<decision>`): who (the actor),
 * the row, its kind, the state before and after and, when the academy reads one (`forAcademy`), its reason. The
 * reviewer's own reason goes in the record's `reason` (the caller sets it), never the reference.
 */
export function decisionAudit(
  r: { id: string; kind: string; rootPath: string },
  action: RequirementDecision,
  moved: { from: string; to: string },
  forAcademy: string | null,
): AuditInput {
  return {
    action: `requirement.review_${action}`,
    scopePath: r.rootPath,
    target: { type: "requirement", id: r.id, label: r.kind },
    changes: [
      { field: "state", before: moved.from, after: moved.to, class: "public" },
      ...(forAcademy !== null
        ? [{ field: "academy_reason", after: forAcademy, class: "internal" as const }]
        : []),
    ],
  };
}

/**
 * The academy's audit record of an Ops reviewer asking it for a document (`requirement.asked`):
 * who (the actor), when (the record's time), why (the reviewer's reason), the kind and who it is
 * for. Nothing was sent yet, so there is no value or file to leave out.
 */
export function askAudit(r: AuditFacts, reason: string): AuditInput {
  return {
    action: "requirement.asked",
    scopePath: r.rootPath,
    target: { type: "requirement", id: r.id, label: r.kind },
    changes: [
      { field: "state", before: null, after: "asked", class: "public" },
      { field: "kind", after: r.kind, class: "public" },
      { field: "requester", after: r.requester, class: "public" },
    ],
    reason,
  };
}

/** The operator trail line for an ask / an opening / a reveal / a decision: ids, kinds, reason. */
export function trailBody(
  r: { id: string; kind: string },
  what: "asked" | "opened" | "revealed" | RequirementDecision,
  reason?: string,
): string {
  const head = `Requirement ${r.id} (${r.kind})`;
  const verb =
    what === "asked"
      ? "asked of the academy"
      : what === "opened"
        ? "document opened"
        : what === "revealed"
          ? "reference revealed"
          : `decision ${what}`;
  return reason ? `${head}: ${verb} — ${reason}` : `${head}: ${verb}`;
}
