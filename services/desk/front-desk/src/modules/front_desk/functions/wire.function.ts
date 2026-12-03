/*
 * frontdesk wire types — the client contract (`@academorix/api` front-desk.ts) with branded ids
 * and literal unions widened to strings. `platform/service-kit/__tests__/contracts.test.ts` checks they still fit.
 */

export interface MoneyWire {
  amountMinor: number;
  currency: string;
}

export interface ArrivalCountsWire {
  expected: number;
  here: number;
  notComing: number;
  pickedUp: number;
  total: number;
}

export interface ArrivalRowWire {
  athleteId: string;
  name: string;
  /**
   * Always null (ACA-3954, CTO ruling 3 Dec): a realistic photo of a child is never a list avatar;
   * the board draws the character or initials. Kept on the wire for the client contract.
   */
  photoUrl: string | null;
  /** The child's Photos consent stands (safety's consent record); false when safety did not answer. */
  photoConsent: boolean;
  state: string;
  /** "station" when the only arrival recorded was a name search at the check-in station (no member of staff saw the child). */
  source?: string;
  pickedUpBy: string | null;
  hasMedicalAlert: boolean;
  pickupList: {
    authorisationId: string;
    name: string;
    relationship: string;
    isGuardian: boolean;
  }[];
}

export interface ReceptionSessionWire {
  eventId: string;
  title: string;
  teamName: string;
  sportKey: string;
  venue: string;
  branchName: string;
  startsAt: string;
  endsAt: string;
  meetAt: string | null;
  phase: string;
  cancelled: boolean;
  counts: ArrivalCountsWire;
  arrivals: ArrivalRowWire[];
  canCheckIn: boolean;
}

export interface ReceptionBoardWire {
  date: string;
  /** The branch (scp_…) the sessions are narrowed to; null = everything the caller may see. */
  branchId: string | null;
  sessions: ReceptionSessionWire[];
  totals: ArrivalCountsWire;
  visitorsOnSite: number;
  visitorAlerts: number;
  approvalsWaiting: number;
  can: { checkIn: boolean; visitors: boolean; approvals: boolean; takePayment: boolean };
}

export interface WalkInMatchWire {
  kind: string;
  id: string;
  name: string;
  detail: string;
  payerUserId: string | null;
  todaySession: { eventId: string; title: string; state: string } | null;
  children: { id: string; name: string }[];
  openInvoices: number;
  amountDue: MoneyWire | null;
}

export interface VisitorViewWire {
  id: string;
  name: string;
  company: string | null;
  purpose: string;
  hostName: string;
  hostUserId: string | null;
  badge: string;
  area: string;
  nearMinors: boolean;
  escortUserId: string | null;
  escortName: string | null;
  inAt: string;
  outAt: string | null;
  checkedInBy: string;
  redactedAt: string | null;
  flags: string[];
  retainUntil: string | null;
  checkedInByName: string;
}

export interface VisitorLogWire {
  date: string;
  onSite: VisitorViewWire[];
  today: VisitorViewWire[];
  recent: VisitorViewWire[];
  escorts: { userId: string; name: string }[];
  nextBadge: string;
  retentionDays: number;
}

export interface DayPassVenueViewWire {
  id: string;
  name: string;
  branchName: string;
  dailyCapacity: number;
  price: MoneyWire;
  minUnaccompaniedAge: number;
  date: string;
  sold: number;
  remaining: number;
}

export interface DayPassViewWire {
  id: string;
  venueId: string;
  validOn: string;
  holderName: string;
  orderId: string;
  status: string;
  soldAt: string;
  soldBy: string;
  usedAt: string | null;
  venueName: string;
  orderNumber: string | null;
  soldByName: string;
}

export interface DayPassSaleWire {
  passes: DayPassViewWire[];
  orderId: string;
  orderNumber: string;
  total: MoneyWire;
}

export interface ApprovalWire {
  id: string;
  kind: string;
  sourceId: string;
  title: string;
  summary: string;
  requestedByName: string;
  requestedAt: string;
  amount: MoneyWire | null;
  athlete: { id: string; name: string } | null;
  href: string;
  overdue: boolean;
  priority: string;
  can: { decide: boolean; blocker: string | null };
  noteRequiredToReject: boolean;
}

export interface ApprovalInboxWire {
  rows: ApprovalWire[];
  counts: {
    total: number;
    overdue: number;
    decidable: number;
    byKind: {
      refund: number;
      transfer: number;
      playing_up: number;
      discount: number;
      document: number;
      leave: number;
    };
  };
  hiddenKinds: string[];
}

export interface DecideApprovalResultWire {
  ok: string[];
  failed: { id: string; message: string }[];
}

/** safety's pickup verdict, relayed as is. */
export interface VerifyPickupResultWire {
  outcome: string;
  reason: string;
  /** The catalogue code of a reason the apps translate (ACA-2769), or null. */
  reasonCode?: string | null;
  athleteId: string | null;
  athleteName: string | null;
  collector: { name: string; relationship: string; photoRef: string | null } | null;
  pickupEvent: {
    id: string;
    athleteId: string;
    eventId: string | null;
    outcome: string;
    method: string;
    collectorName: string;
    authorisationId: string | null;
    code: string | null;
    verifiedBy: string;
    at: string;
    reason: string;
    verifiedByName: string;
    eventTitle: string | null;
  } | null;
  alerted: boolean;
}

/** `GET /front-desk/today` — the desk dashboard's day (`FrontDeskToday` in @academorix/api). */
export interface FrontDeskTodayWire {
  date: string;
  sessions: number;
  expected: number;
  checkedIn: number;
  pickedUp: number;
  visitorsOnSite: number;
  paymentsDue: {
    currency: string;
    today: number;
    todayMinor: number;
    overdue: number;
    overdueMinor: number;
  } | null;
}

// --- till (X.71) ------------------------------------------------------------------------------

export interface TillTotalsWire {
  float: MoneyWire;
  cashIn: MoneyWire;
  cashOut: MoneyWire;
  cashTaken: MoneyWire;
  cardTaken: MoneyWire;
  payments: number;
  expectedCash: MoneyWire;
}

export interface TillMovementWire {
  id: string;
  sessionId: string;
  kind: string;
  method: string | null;
  amount: MoneyWire;
  note: string | null;
  orderId: string | null;
  orderNumber: string | null;
  invoiceNumber: string | null;
  payerName: string | null;
  reference: string | null;
  receiptNumber: string | null;
  at: string;
  byName: string;
}

export interface TillSessionWire {
  id: string;
  cashierUserId: string;
  cashierName: string;
  status: string;
  currency: string;
  openedAt: string;
  closedAt: string | null;
  totals: TillTotalsWire;
  counted: MoneyWire | null;
  variance: MoneyWire | null;
  varianceReason: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  movements: TillMovementWire[];
  mine: boolean;
  can: { review: boolean };
}

export interface TillStateWire {
  session: TillSessionWire | null;
  reviewThreshold: MoneyWire;
  awaitingReview: number;
  can: { run: boolean; review: boolean };
}

export interface TillDayWire {
  date: string;
  sessions: TillSessionWire[];
  totals: TillTotalsWire;
  counted: MoneyWire;
  variance: MoneyWire;
  openTills: number;
  awaitingReview: number;
}

export interface TillReceiptWire extends TillMovementWire {
  receiptNumber: string;
  academyName: string;
}

// --- the check-in station (review H3 / M2) ---------------------------------------------------------

/**
 * What the check-in station may know of a session: counts, and who is expected as ids with a
 * state. No name, photo, medical flag or pickup person: the screen is family-facing.
 */
export interface StationSessionWire {
  eventId: string;
  title: string;
  teamName: string;
  startsAt: string;
  endsAt: string;
  phase: string;
  cancelled: boolean;
  counts: ArrivalCountsWire;
  athletes: { athleteId: string; state: string }[];
  canCheckIn: boolean;
}

export interface StationBoardWire {
  date: string;
  sessions: StationSessionWire[];
  can: { checkIn: boolean };
}

/** One child found by first name + last initial, today's session only. */
export interface StationMatchWire {
  athleteId: string;
  /** "Sam K." — never the full name. */
  label: string;
  eventId: string;
  sessionTitle: string;
  state: string;
  /** The caller may check this child in right now. */
  canCheckIn: boolean;
}

/** The outcome of a check-in at the station: a short label and the session's new counts. */
export interface StationCheckInWire {
  label: string;
  eventId: string;
  counts: ArrivalCountsWire;
  /** The child's state after this: "arrived" (a name search) or "checked_in". */
  state: string;
}

// --- the reception screen (L-C1, ACA-1452; mirrored by packages/academorix/api/src/core/academy/front-desk.ts) ---

/** A session on the lobby screen: never its title, notes, roster or a count of children. */
export interface ReceptionScreenSessionWire {
  eventId: string;
  teamName: string;
  /** training | match | trial */
  kind: string;
  sportKey: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  /** upcoming | arriving | live | finished */
  phase: string;
  cancelled: boolean;
}

/** Today's match on the lobby screen: counts and club names only. */
export interface ReceptionScreenScoreWire {
  fixtureId: string;
  teamName: string;
  opponent: string | null;
  sportKey: string;
  startsAt: string;
  status: string;
  /** Null for a team under 9, and before a count exists. */
  ours: number | null;
  theirs: number | null;
  scoresHidden: boolean;
}

/** A pinned announcement to families or members (title and a short body). */
export interface ReceptionScreenNoticeWire {
  id: string;
  title: string;
  body: string;
  translations: Record<string, { title: string; body: string }>;
  publishedAt: string;
}

export interface ReceptionScreenWire {
  date: string;
  timeZone: string;
  /** The branch (scp_…) the screen is narrowed to; null = everything the caller may see. */
  branchId: string | null;
  sessions: ReceptionScreenSessionWire[];
  scores: ReceptionScreenScoreWire[];
  notices: ReceptionScreenNoticeWire[];
}
