import { consoleRolesWith } from "@academorix/iam";
import type {
  Approval,
  ApprovalKind,
  ArrivalCounts,
  ArrivalState,
  DayPass,
  DayPassVenue,
  DeskStage,
  Id,
  Iso,
  IsoDate,
  Money,
  PickupRelationship,
  SessionPhase,
  TillMovementKind,
  TillPaymentMethod,
  TillStatus,
  VisitorDraft,
  VisitorEntry,
  VisitorFlag,
} from "@academorix/domain";

import type { VerifyPickupInput, VerifyPickupResult } from "../care/safety";
import type { Idempotent } from "../idempotency";

/*
 * Front desk (M9, blueprint §10.20) — `services/academorix/academy/reception` later.
 *
 *   Reception   today's board (arrivals by session, on safety's session timeline), desk
 *               check-in (Arrived / Checked in only), pickup at the desk (safety's pickup
 *               rules), walk-in lookup across athletes and guardians.
 *   Visitors    the visitor log (minimal PII, redacted after retention) with the
 *               "never alone with minors" escort flag; day passes sold as commerce orders
 *               under a per-venue daily capacity.
 *   Approvals   ONE inbox over every module's pending decisions. A read model: deciding
 *               calls the owning module's API under the owning module's permission.
 *
 * Tenant, actor and role come from the session. Reception + visitors need `reception.use`
 * / `visitors.manage`; desk check-in needs `reception.checkin` (console desk roles
 * academy-wide, head coaches for their own teams); the inbox needs `approvals.view`.
 */

/** Console roles that run the reception board. Derived from @academorix/iam. */
export const RECEPTION_ROLES = consoleRolesWith("reception.use");
/** Console roles that log visitors and sell day passes. */
export const VISITOR_ROLES = consoleRolesWith("visitors.manage");
/** Console roles that see the approvals inbox. */
export const APPROVAL_INBOX_ROLES = consoleRolesWith("approvals.view");

// --- reception ------------------------------------------------------------------------------

export interface DeskPickupOption {
  authorisationId: string;
  name: string;
  relationship: PickupRelationship;
  isGuardian: boolean;
}

export interface ArrivalRow {
  athleteId: Id<"athlete">;
  name: string;
  /** Sent only while the child's Photos consent stands; null otherwise. */
  photoUrl: string | null;
  /** The child's Photos consent stands (row 7.8): the desk shows the photo only when true. */
  photoConsent: boolean;
  state: ArrivalState;
  /** "station": the only arrival is a name search at the check-in station, not seen by staff. */
  source?: "desk" | "station";
  /** "Grandpa · 17:04" once picked up. */
  pickedUpBy: string | null;
  /** A flag only — the detail stays on the time-gated medical card. */
  hasMedicalAlert: boolean;
  /** Names + relationship only (never phone numbers or codes). */
  pickupList: readonly DeskPickupOption[];
}

export interface ReceptionSession {
  eventId: Id<"event">;
  title: string;
  teamName: string;
  sportKey: string;
  venue: string;
  branchName: string;
  startsAt: Iso;
  endsAt: Iso;
  meetAt: Iso | null;
  phase: SessionPhase;
  cancelled: boolean;
  counts: ArrivalCounts;
  arrivals: readonly ArrivalRow[];
  /** The caller may check athletes in / verify pickups for this session. */
  canCheckIn: boolean;
}

export interface ReceptionBoard {
  date: IsoDate;
  /** The branch the sessions are narrowed to (`frontDesk.defaultBranch`); null = no filter. */
  branchId: Id<"scope"> | null;
  sessions: readonly ReceptionSession[];
  totals: ArrivalCounts;
  visitorsOnSite: number;
  /** Visitors near minors without an escort — the desk's first job. */
  visitorAlerts: number;
  approvalsWaiting: number;
  /** What this caller may do at the desk. */
  can: { checkIn: boolean; visitors: boolean; approvals: boolean; takePayment: boolean };
}

export interface DeskCheckInInput extends Idempotent {
  eventId: Id<"event">;
  athleteIds: readonly Id<"athlete">[];
  stage: DeskStage;
  /** When the desk saw it (offline replay); the server bounds it to 12 h past / 5 min future. */
  observedAt?: string;
}

export interface WalkInMatch {
  kind: "athlete" | "guardian";
  id: string;
  name: string;
  /** "U10 Boys · Football" / "Parent of Adam, Layla". */
  detail: string;
  /** Guardians: the user id for commerce (take payment); athletes: their primary payer. */
  payerUserId: Id<"user"> | null;
  /** Athletes: today's session, if any (check in from the lookup). */
  todaySession: { eventId: Id<"event">; title: string; state: ArrivalState } | null;
  /** Guardians: their children on the books. */
  children: readonly { id: Id<"athlete">; name: string }[];
  openInvoices: number;
  amountDue: Money | null;
}

// --- the check-in station (review H3 / M2) ---------------------------------------------------

/**
 * What the check-in station knows of a session: counts, and the athletes expected as ids with a
 * state. No name, photo, medical flag or pickup person: families stand in front of that screen.
 */
export interface StationSession {
  eventId: Id<"event">;
  title: string;
  teamName: string;
  startsAt: Iso;
  endsAt: Iso;
  phase: SessionPhase;
  cancelled: boolean;
  counts: ArrivalCounts;
  athletes: readonly { athleteId: Id<"athlete">; state: ArrivalState }[];
  canCheckIn: boolean;
}

export interface StationBoard {
  date: IsoDate;
  sessions: readonly StationSession[];
  can: { checkIn: boolean };
}

/** A child expected today, found by first name + last initial. */
export interface StationMatch {
  athleteId: Id<"athlete">;
  /** "Sam K." — never the full name. */
  label: string;
  eventId: Id<"event">;
  sessionTitle: string;
  state: ArrivalState;
  canCheckIn: boolean;
}

/**
 * How a child was found at the station: a scanned card (`code`) or the staff PIN (`staff`) checks
 * them in; a name search (`name`) only records that they arrived (the server decides, one switch).
 */
export type StationCheckInMethod = "code" | "name" | "staff";

export interface StationCheckInInput extends Idempotent {
  eventId: Id<"event">;
  athleteId: Id<"athlete">;
  method: StationCheckInMethod;
}

export interface StationCheckIn {
  /** "Sam K." */
  label: string;
  eventId: Id<"event">;
  counts: ArrivalCounts;
  /** The child's state after this: "arrived" for a name search, else "checked_in". */
  state: ArrivalState;
}

// --- visitors + day passes --------------------------------------------------------------------

export interface VisitorView extends VisitorEntry {
  flags: readonly VisitorFlag[];
  /** When the name is redacted (30 days after sign-out); null while on site. */
  retainUntil: Iso | null;
  checkedInByName: string;
}

export interface VisitorLog {
  date: IsoDate;
  onSite: readonly VisitorView[];
  today: readonly VisitorView[];
  /** Older entries still inside retention (redacted ones show as "Visitor (redacted)"). */
  recent: readonly VisitorView[];
  /** Staff who can escort a visitor today. */
  escorts: readonly { userId: Id<"user">; name: string }[];
  nextBadge: string;
  retentionDays: number;
}

export interface CheckInVisitorInput extends Idempotent, VisitorDraft {}

/** A check-in gate (attendance's `gates`): a door / reader at a branch. */
export interface CheckInGate {
  id: string;
  label: string;
  scopePath: string;
}

/** A band / card / QR read at a gate — the staff phone (NFC or camera) or a fixed reader. */
export interface GateCheckInInput extends Idempotent {
  /** The credential's UID as read (any case, with or without `:` separators). */
  uid: string;
  gateId: string;
}

/** checked_in · already (repeat tap / marked) · no_session · refused (lost / revoked band). */
export type GateCheckInOutcome = "checked_in" | "already" | "no_session" | "refused";

export interface GateCheckInResult {
  outcome: GateCheckInOutcome;
  holderKind: string;
  holderId: string;
  eventId: string | null;
  credentialStatus: string;
}

export interface DayPassVenueView extends DayPassVenue {
  date: IsoDate;
  sold: number;
  remaining: number;
}

export interface DayPassView extends DayPass {
  venueName: string;
  orderNumber: string | null;
  soldByName: string;
}

export interface SellDayPassInput extends Idempotent {
  venueId: string;
  validOn: IsoDate;
  holderNames: readonly string[];
  /** A family on the books pays on their account; null = the desk's walk-in account. */
  payerUserId: Id<"user"> | null;
}

export interface DayPassSale {
  passes: readonly DayPassView[];
  orderId: string;
  orderNumber: string;
  total: Money;
}

// --- approvals --------------------------------------------------------------------------------

export interface ApprovalInbox {
  rows: readonly Approval[];
  counts: {
    total: number;
    overdue: number;
    decidable: number;
    byKind: Record<ApprovalKind, number>;
  };
  /** Kinds the caller can't see at all (no read permission in the owning module). */
  hiddenKinds: readonly ApprovalKind[];
}

export interface DecideApprovalInput extends Idempotent {
  approvalIds: readonly string[];
  approve: boolean;
  note?: string | null;
}

export interface DecideApprovalResult {
  ok: readonly string[];
  failed: readonly { id: string; message: string }[];
}

// --- till (X.71) ------------------------------------------------------------------------------

export interface TillTotals {
  float: Money;
  cashIn: Money;
  cashOut: Money;
  cashTaken: Money;
  cardTaken: Money;
  payments: number;
  /** float + cash in − cash out + cash payments (card never touches the drawer). */
  expectedCash: Money;
}

export interface TillMovement {
  id: string;
  sessionId: string;
  kind: TillMovementKind;
  method: TillPaymentMethod | null;
  amount: Money;
  note: string | null;
  orderId: string | null;
  orderNumber: string | null;
  invoiceNumber: string | null;
  payerName: string | null;
  reference: string | null;
  /** R-000042 on a payment; null on cash in / out. */
  receiptNumber: string | null;
  at: Iso;
  byName: string;
}

export interface TillSession {
  id: string;
  cashierUserId: Id<"user">;
  cashierName: string;
  status: TillStatus;
  currency: string;
  openedAt: Iso;
  closedAt: Iso | null;
  totals: TillTotals;
  counted: Money | null;
  /** counted − expected; negative = short. */
  variance: Money | null;
  varianceReason: string | null;
  reviewedByName: string | null;
  reviewedAt: Iso | null;
  reviewNote: string | null;
  movements: readonly TillMovement[];
  mine: boolean;
  can: { review: boolean };
}

export interface TillState {
  /** The caller's open till, or their last one while it waits for a variance review. */
  session: TillSession | null;
  reviewThreshold: Money;
  /** Other cashiers' tills waiting for the caller's review (finance). */
  awaitingReview: number;
  can: { run: boolean; review: boolean };
}

/** End of day / Z-report: the day's tills, totals, and every till still open or in review. */
export interface TillDay {
  date: IsoDate;
  sessions: readonly TillSession[];
  totals: TillTotals;
  counted: Money;
  variance: Money;
  openTills: number;
  awaitingReview: number;
}

export interface TillReceipt extends TillMovement {
  receiptNumber: string;
  academyName: string;
}

// --- the reception screen (L-C1, ACA-1452; `frontDesk.receptionScreen`) -------------------------

/** A session on the lobby screen: never its title, notes, roster or a count of children. */
export interface ReceptionScreenSession {
  eventId: string;
  teamName: string;
  kind: "training" | "match" | "trial" | (string & {});
  sportKey: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  phase: "upcoming" | "arriving" | "live" | "finished" | (string & {});
  cancelled: boolean;
}

/** Today's match on the lobby screen: counts and club names only (none for a team under 9). */
export interface ReceptionScreenScore {
  fixtureId: string;
  teamName: string;
  opponent: string | null;
  sportKey: string;
  startsAt: string;
  status: string;
  ours: number | null;
  theirs: number | null;
  scoresHidden: boolean;
}

/** A pinned announcement to families or members. */
export interface ReceptionScreenNotice {
  id: string;
  title: string;
  body: string;
  translations: Readonly<Record<string, { title: string; body: string }>>;
  publishedAt: string;
}

export interface ReceptionScreen {
  date: IsoDate;
  timeZone: string;
  branchId: string | null;
  sessions: readonly ReceptionScreenSession[];
  scores: readonly ReceptionScreenScore[];
  notices: readonly ReceptionScreenNotice[];
}

export interface FrontDeskApi {
  // reception
  /** `branchScopeId` narrows the sessions to one branch's subtree (a filter inside the grants). */
  receptionBoard(query?: { date?: IsoDate; branchScopeId?: Id<"scope"> }): Promise<ReceptionBoard>;
  /**
   * The reception screen's read (`frontDesk.receptionScreen`; desk roles and head coaches): today's
   * sessions, scores and pinned notices, with no person on it. The screen waits for its board.
   */
  receptionScreen(query?: { branchScopeId?: Id<"scope"> }): Promise<ReceptionScreen>;
  /** Arrived / Checked in on safety's session timeline — never starts or ends a session. */
  deskCheckIn(input: DeskCheckInInput): Promise<ReceptionSession>;
  /** Pickup at the desk: safety's `verifyPickup` rules (unknown person ⇒ blocked + alert). */
  deskVerifyPickup(input: VerifyPickupInput): Promise<VerifyPickupResult>;
  walkInLookup(query: { q: string }): Promise<readonly WalkInMatch[]>;
  /** The check-in station's board: counts and expected ids, no names (the tenant and scope are the session's). */
  stationBoard(): Promise<StationBoard>;
  /** The station's search: exact first name + last initial ("Sam K"), today's expected children only. */
  stationLookup(query: { q: string }): Promise<readonly StationMatch[]>;
  /** Check one child in at the station; the answer is a short label and the session's counts. */
  stationCheckIn(input: StationCheckInInput): Promise<StationCheckIn>;
  /** Active gates the caller can see (attendance `GET /attendance/gates`). */
  checkInGates(): Promise<readonly CheckInGate[]>;
  /** A tap at a gate: marks the holder present on today's session (`POST /attendance/check-in`). */
  gateCheckIn(input: GateCheckInInput): Promise<GateCheckInResult>;

  // visitors + day passes
  visitorLog(query?: { date?: IsoDate }): Promise<VisitorLog>;
  checkInVisitor(input: CheckInVisitorInput): Promise<VisitorView>;
  checkOutVisitor(input: Idempotent & { visitorId: string }): Promise<VisitorView>;
  assignVisitorEscort(
    input: Idempotent & { visitorId: string; escortUserId: Id<"user"> | null },
  ): Promise<VisitorView>;
  dayPassVenues(query?: { date?: IsoDate }): Promise<readonly DayPassVenueView[]>;
  dayPasses(query?: { date?: IsoDate }): Promise<readonly DayPassView[]>;
  sellDayPass(input: SellDayPassInput): Promise<DayPassSale>;
  redeemDayPass(input: Idempotent & { passId: string }): Promise<DayPassView>;

  // till (cashier sessions, X.71)
  tillState(): Promise<TillState>;
  openTill(input: Idempotent & { floatMinor: number }): Promise<TillSession>;
  recordTillMovement(
    input: Idempotent & { kind: "cash_in" | "cash_out"; amountMinor: number; note: string },
  ): Promise<TillSession>;
  /** Settles an order's amount due on the caller's open till; returns the receipt. */
  /**
   * `card_on_file` (ACA-2442) charges the payer's saved card (`paymentMethodId`) with their
   * consent (`payerConsented`); the receipt names the card (brand + last 4) as a card line.
   */
  takeTillPayment(
    input: Idempotent & {
      orderId: string;
      method: TillPaymentMethod;
      reference: string;
      paymentMethodId?: string | null;
      payerConsented?: boolean;
    },
  ): Promise<TillMovement>;
  closeTill(
    input: Idempotent & { countedMinor: number; reason?: string | null },
  ): Promise<TillSession>;
  /** Four-eyes sign-off of a variance over the threshold (finance, never the cashier). */
  reviewTill(input: Idempotent & { sessionId: string; note: string }): Promise<TillSession>;
  tillDay(query?: { date?: IsoDate }): Promise<TillDay>;
  tillReceipt(query: { movementId: string }): Promise<TillReceipt>;

  // approvals
  approvals(query?: { kind?: ApprovalKind }): Promise<ApprovalInbox>;
  /** Each id is decided by its owning module; one failing never blocks the others. */
  decideApprovals(input: DecideApprovalInput): Promise<DecideApprovalResult>;
}
