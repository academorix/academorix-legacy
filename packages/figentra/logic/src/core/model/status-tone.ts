import type {
  ArrivalState,
  AttendanceStatus,
  CaseStatus,
  ConcernSeverity,
  CredentialStatus,
  DisputeStatus,
  DocumentReviewState,
  ExpenseStatus,
  GradingOutcome,
  GradingSessionStatus,
  IncidentStatus,
  InjuryStatus,
  InvoiceStatus,
  LadderChallengeStatus,
  LeadStage,
  MedicalClearance,
  MembershipStatus,
  OfferStatus,
  OrderStatus,
  PayRunStatus,
  RefundStatus,
  RegistrationStatus,
  ReturnStatus,
  RsvpStatus,
  SafeguardingStatus,
  SignatureRequestStatus,
  WaitlistStatus,
} from "@academorix/domain";

/*
 * One tone per status, for every app (sweep piece 4, u21 to u24). A tone is a meaning, not a
 * colour: each app maps it to its own chip (`toWebTone` for HeroUI, the native pill takes the word
 * as it is) and keeps its own words and icons. Status is never carried by colour alone, so the
 * apps still print the word.
 *
 * How a tone is chosen: success = done well, info = in flight or informational, warning = waits
 * for somebody, danger = failed or at risk, neutral = inactive, closed or a plain decision.
 *
 * Where the console and the app disagreed about one status, the table holds one value and the
 * difference is written in STATUS_TONE_DRIFT. An app adopts such an entry only after the Build
 * Box has decided; the other entries are the same in every copy and can be adopted at once.
 */

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

/** The tone words HeroUI's `Chip` takes. */
export type WebTone = "default" | "accent" | "success" | "warning" | "danger";

const WEB_TONE: Record<StatusTone, WebTone> = {
  neutral: "default",
  info: "accent",
  success: "success",
  warning: "warning",
  danger: "danger",
};

/** A tone as a HeroUI chip colour (`info` is the accent, `neutral` the default). */
export function toWebTone(tone: StatusTone): WebTone {
  return WEB_TONE[tone];
}

/** The tone a HeroUI chip colour stands for (the reverse of `toWebTone`). */
export function fromWebTone(tone: WebTone): StatusTone {
  return tone === "accent" ? "info" : tone === "default" ? "neutral" : tone;
}

const TABLES = {
  invoice: {
    draft: "neutral",
    issued: "warning",
    partially_paid: "warning",
    paid: "success",
    overdue: "danger",
    void: "neutral",
  } satisfies Record<InvoiceStatus, StatusTone>,
  membership: {
    trialing: "info",
    active: "success",
    past_due: "danger",
    paused: "neutral",
    cancelled: "neutral",
  } satisfies Record<MembershipStatus, StatusTone>,
  rsvp: {
    pending: "warning",
    confirmed: "success",
    declined: "neutral",
    cancelled: "danger",
  } satisfies Record<RsvpStatus, StatusTone>,
  attendance: {
    present: "success",
    late: "warning",
    absent: "danger",
    excused: "neutral",
  } satisfies Record<AttendanceStatus, StatusTone>,
  order: {
    draft: "neutral",
    pending_payment: "warning",
    paid: "success",
    fulfilled: "success",
    completed: "success",
    cancelled: "neutral",
    partially_refunded: "info",
    refunded: "info",
  } satisfies Record<OrderStatus, StatusTone>,
  refund: {
    pending_approval: "warning",
    processed: "success",
    rejected: "neutral",
    failed: "danger",
  } satisfies Record<RefundStatus, StatusTone>,
  return: {
    requested: "warning",
    approved: "info",
    rejected: "neutral",
    received: "info",
    refunded: "success",
    exchanged: "success",
  } satisfies Record<ReturnStatus, StatusTone>,
  dispute: {
    needs_response: "warning",
    under_review: "info",
    won: "success",
    lost: "danger",
    accepted: "neutral",
  } satisfies Record<DisputeStatus, StatusTone>,
  supportCase: {
    open: "warning",
    in_progress: "info",
    awaiting_family: "warning",
    resolved: "success",
    closed: "neutral",
  } satisfies Record<CaseStatus, StatusTone>,
  registration: {
    submitted: "info",
    in_review: "warning",
    accepted: "success",
    waitlisted: "neutral",
    declined: "danger",
    withdrawn: "neutral",
  } satisfies Record<RegistrationStatus, StatusTone>,
  offer: {
    sent: "info",
    accepted: "success",
    declined: "neutral",
    expired: "danger",
    withdrawn: "neutral",
  } satisfies Record<OfferStatus, StatusTone>,
  waitlist: {
    waiting: "neutral",
    offered: "info",
    placed: "success",
    declined: "neutral",
    lapsed: "danger",
    removed: "neutral",
  } satisfies Record<WaitlistStatus, StatusTone>,
  leadStage: {
    new: "info",
    contacted: "neutral",
    trial_booked: "warning",
    trial_done: "warning",
    offer: "info",
    won: "success",
    lost: "danger",
  } satisfies Record<LeadStage, StatusTone>,
  incident: {
    awaiting_sign_off: "warning",
    signed_off: "success",
    disputed: "danger",
  } satisfies Record<IncidentStatus, StatusTone>,
  injury: {
    available: "success",
    injured: "danger",
    cleared: "info",
  } satisfies Record<InjuryStatus, StatusTone>,
  medicalClearance: {
    valid: "success",
    expired: "danger",
    unknown: "warning",
  } satisfies Record<MedicalClearance, StatusTone>,
  documentReview: {
    pending: "info",
    verified: "success",
    rejected: "warning",
  } satisfies Record<DocumentReviewState, StatusTone>,
  signature: {
    pending: "info",
    signed: "success",
    declined: "danger",
    expired: "warning",
    cancelled: "neutral",
  } satisfies Record<SignatureRequestStatus, StatusTone>,
  credential: {
    valid: "success",
    expiring: "warning",
    expired: "danger",
    missing: "danger",
    unverified: "neutral",
  } satisfies Record<CredentialStatus, StatusTone>,
  concernSeverity: {
    immediate_risk: "danger",
    high: "danger",
    medium: "warning",
    low: "neutral",
  } satisfies Record<ConcernSeverity, StatusTone>,
  safeguardingCase: {
    new: "info",
    triage: "warning",
    investigating: "warning",
    referred: "info",
    closed: "neutral",
  } satisfies Record<SafeguardingStatus, StatusTone>,
  arrival: {
    expected: "neutral",
    not_coming: "neutral",
    arrived: "info",
    checked_in: "success",
    in_session: "success",
    done: "warning",
    picked_up: "neutral",
  } satisfies Record<ArrivalState, StatusTone>,
  gradingOutcome: {
    pending: "neutral",
    passed: "success",
    failed: "warning",
    absent: "neutral",
  } satisfies Record<GradingOutcome, StatusTone>,
  gradingSession: {
    planned: "info",
    completed: "success",
    cancelled: "neutral",
  } satisfies Record<GradingSessionStatus, StatusTone>,
  ladderChallenge: {
    open: "info",
    played: "success",
    forfeited: "warning",
    withdrawn: "neutral",
  } satisfies Record<LadderChallengeStatus, StatusTone>,
  expense: {
    submitted: "warning",
    approved: "info",
    rejected: "danger",
    paid: "success",
  } satisfies Record<ExpenseStatus, StatusTone>,
  payRun: {
    draft: "neutral",
    approved: "info",
    exported: "warning",
    paid: "success",
  } satisfies Record<PayRunStatus, StatusTone>,
} as const;

type Tables = typeof TABLES;

/** Every kind of status that has a tone table. */
export type StatusKind = keyof Tables;

/** The statuses of one kind, as the domain names them. */
export type StatusValue<K extends StatusKind> = keyof Tables[K] & string;

/**
 * The tone of one status. A status the table does not know (a server that added a word the app has
 * not shipped yet) is `neutral`, never a thrown error and never a colour made up on the spot.
 */
export function statusTone<K extends StatusKind>(kind: K, value: StatusValue<K>): StatusTone {
  const table: Readonly<Record<string, StatusTone>> = TABLES[kind];
  return Object.hasOwn(table, value) ? table[value]! : "neutral";
}

/** A whole table, for a screen that maps a list at once. */
export function statusTones<K extends StatusKind>(kind: K): Readonly<Tables[K]> {
  return TABLES[kind];
}

/** One status where the apps disagreed before this table: what each said and what the table holds. */
export interface StatusToneDrift {
  kind: StatusKind;
  value: string;
  /** What the console showed (HeroUI words mapped to tones). */
  console: StatusTone;
  /** What the phone app showed. */
  mobile: StatusTone;
  /** What the table holds. */
  chosen: StatusTone;
}

/**
 * Entries not adopted until the Build Box decides (found 17 Nov 2026, console against the phone
 * app). A copy that shows another tone than the table is a behaviour change when it adopts the
 * table, so these stay in the apps for now.
 */
export const STATUS_TONE_DRIFT: readonly StatusToneDrift[] = [
  { kind: "invoice", value: "issued", console: "info", mobile: "warning", chosen: "warning" },
  { kind: "membership", value: "paused", console: "warning", mobile: "neutral", chosen: "neutral" },
  { kind: "order", value: "paid", console: "info", mobile: "success", chosen: "success" },
  { kind: "order", value: "fulfilled", console: "info", mobile: "success", chosen: "success" },
  {
    kind: "order",
    value: "partially_refunded",
    console: "warning",
    mobile: "info",
    chosen: "info",
  },
  { kind: "order", value: "refunded", console: "neutral", mobile: "info", chosen: "info" },
  { kind: "refund", value: "rejected", console: "neutral", mobile: "danger", chosen: "neutral" },
  { kind: "return", value: "rejected", console: "neutral", mobile: "danger", chosen: "neutral" },
  {
    kind: "documentReview",
    value: "pending",
    console: "neutral",
    mobile: "info",
    chosen: "info",
  },
];
