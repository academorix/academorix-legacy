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
  VisitorDraft,
  VisitorEntry,
  VisitorFlag,
} from "@academorix/domain";

import type { VerifyPickupInput, VerifyPickupResult } from "./safety";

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

interface Idempotent {
  idempotencyKey: string;
}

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
  photoUrl: string | null;
  state: ArrivalState;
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

export interface FrontDeskApi {
  // reception
  receptionBoard(query?: { date?: IsoDate }): Promise<ReceptionBoard>;
  /** Arrived / Checked in on safety's session timeline — never starts or ends a session. */
  deskCheckIn(input: DeskCheckInInput): Promise<ReceptionSession>;
  /** Pickup at the desk: safety's `verifyPickup` rules (unknown person ⇒ blocked + alert). */
  deskVerifyPickup(input: VerifyPickupInput): Promise<VerifyPickupResult>;
  walkInLookup(query: { q: string }): Promise<readonly WalkInMatch[]>;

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

  // approvals
  approvals(query?: { kind?: ApprovalKind }): Promise<ApprovalInbox>;
  /** Each id is decided by its owning module; one failing never blocks the others. */
  decideApprovals(input: DecideApprovalInput): Promise<DecideApprovalResult>;
}
