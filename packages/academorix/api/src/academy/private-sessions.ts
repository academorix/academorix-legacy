import type { Id, Iso, InvoiceStatus, Money, SportKey } from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

/*
 * Private sessions (Schedule › Private sessions) — 1:1 and small-group (≤ 4) bookings with a
 * coach inside his weekly availability.
 *
 * Money: a booking with a price places a commerce order for the payer (the first athlete's
 * paying guardian), which issues an invoice — the console links to it. Nothing here charges a
 * card; payment happens in commerce (family app / front desk). Cancelling an unpaid booking
 * cancels its order (and voids the invoice); a paid one keeps its order for a refund in
 * commerce.
 *
 * Who (decision recorded in `@academorix/iam` console-areas): owners, admins, branch managers
 * and front desk book and cancel (`facilities.book`). A coach opens the page for his own
 * bookings and availability only — payment status is hidden from him.
 */

export type PrivateBookingId = `pvb_${string}`;
/**
 * `requested` — a family asked (row 4.36), no time fixed yet; `proposed` — staff picked one of
 * its preferred times, priced, waiting for the family to accept; `no_show` — the coach / desk
 * marked that the athlete(s) did not come (§13.4).
 */
export type PrivateBookingStatus =
  | "requested"
  | "proposed"
  | "booked"
  | "completed"
  | "cancelled"
  | "no_show";
/** `free` — nothing to pay; `unpaid` — invoiced, open; `overdue`; `paid`; `void` — cancelled. */
export type PrivatePaymentStatus = "free" | "unpaid" | "overdue" | "paid" | "void";

/** One weekly availability window, in the branch's local time ("16:00"–"19:00"). */
export interface AvailabilityWindow {
  /** 1 = Monday … 7 = Sunday (ISO). */
  weekday: number;
  from: string;
  to: string;
  branchName: string;
}

export interface PrivateCoachView {
  staffId: Id<"staff">;
  name: string;
  sports: readonly SportKey[];
  availability: readonly AvailabilityWindow[];
  /** Price for a 60-minute 1:1 (small groups add 50% per extra athlete). */
  hourlyRate: Money;
  /** Upcoming booked minutes this week. */
  bookedMinutesThisWeek: number;
  /** Safety's vetting gate: required credentials valid + verified today. Not cleared = not bookable. */
  cleared: boolean;
}

export interface PrivateBookingView {
  id: PrivateBookingId;
  coach: { staffId: Id<"staff">; name: string };
  athletes: readonly { id: Id<"athlete">; name: string }[];
  kind: "one_to_one" | "small_group";
  startsAt: Iso;
  endsAt: Iso;
  venue: string;
  status: PrivateBookingStatus;
  /** For a proposal: the quoted price of the whole booking (a small group splits it). */
  price: Money | null;
  /**
   * For a proposal: what the caller's family pays, the server's own figure (the caller's share of
   * `price`, the rule the orders use at accept; on the same basis as `price`, so VAT is applied by
   * the display rule, never here). Show it through the price display like `price`, and send it back
   * UNCHANGED as `priceSeen` on accept (never the shown, VAT-converted figure). `null`: free, not the caller's to pay, or the
   * booking is not a proposal.
   */
  ownPrice: Money | null;
  /** A family request's preferred start times (earliest first); empty for a staff booking. */
  preferredSlots: readonly Iso[];
  /**
   * Null for a coach (payment is not his to see). One commerce order + invoice per paying
   * family (a small group splits the price per athlete); `status` is the worst of them.
   */
  payment: {
    status: PrivatePaymentStatus;
    invoices: readonly {
      orderId: string;
      invoiceId: Id<"invoice"> | null;
      invoiceNumber: string | null;
      status: InvoiceStatus | "pending";
      payerName: string;
      amount: Money;
    }[];
  } | null;
  note: string | null;
  cancelReason: string | null;
  /** The payer cancelled after the academy's cutoff (`privateSessions.cancelHoursBefore`): the order stands. */
  lateCancel: boolean;
  /**
   * The coach's vetting clearance lapsed after this upcoming booking was made: staff and the
   * coach see "Not cleared" and find a cover coach. Always false for families.
   */
  coachNotCleared: boolean;
  /**
   * The server's answer: `cancel` for staff and for the paying guardian before the start;
   * `markNoShow` for the session's coach or staff once it has started; `propose` for staff on
   * a request; `accept` for the requester (or payer) on a proposal. A request or proposal is
   * always free to cancel.
   */
  can: { cancel: boolean; markNoShow: boolean; propose: boolean; accept: boolean };
  /**
   * The server's quote for the paying guardian while he may cancel (§13.4): free until
   * `freeUntil` (the academy's `privateSessions.cancelHoursBefore`); after it `late` is true and
   * `fee` — his own invoiced share, null for a free session — stays to pay. Null for staff.
   */
  cancelQuote: { freeUntil: Iso; late: boolean; fee: Money | null } | null;
}

export interface PrivateSessionsBoard {
  coaches: readonly PrivateCoachView[];
  bookings: readonly PrivateBookingView[];
  /** `request` — a family viewer may ask for a session (row 4.36). */
  can: { book: boolean; seePayments: boolean; request: boolean };
  /** The academy calendar's IANA zone: availability windows are read in it. */
  timeZone: string;
  /** A family viewer's own athletes, for a request (children, or himself as an adult); else []. */
  athletes: readonly { id: Id<"athlete">; name: string }[];
}

/** Why a coach is away (spec 057 V.27 / C5): a fixed word, never free text. */
export type AvailabilityExceptionReason = "leave" | "tournament" | "other";

/** Whole local days a coach is away; the planner and private-session booking route around them. */
export interface AvailabilityException {
  id: string;
  /** First and last day away (inclusive, `YYYY-MM-DD` in the academy calendar's zone). */
  from: string;
  until: string;
  reason: AvailabilityExceptionReason;
}

export interface AvailabilityExceptions {
  exceptions: readonly AvailabilityException[];
  timeZone: string;
}

export interface PrivateSessionsApi {
  /**
   * `GET /private-sessions` — coaches with availability and every booking (a coach: his own; a
   * family: the coaches who offer sessions and its own athletes' bookings, with the invoices it
   * pays).
   */
  privateSessions(): Promise<PrivateSessionsBoard>;
  /**
   * Books 1–4 athletes with a coach, inside his availability and clear of his other bookings.
   * Places an order + invoice for the payer when priced; never charges.
   */
  createPrivateBooking(
    input: Idempotent & {
      staffId: Id<"staff">;
      athleteIds: readonly Id<"athlete">[];
      startsAt: Iso;
      durationMinutes: number;
      venue?: string | null;
      note?: string | null;
      /** Default: priced from the coach's rate. `false` books a free session. */
      charge?: boolean;
    },
  ): Promise<PrivateBookingView>;
  cancelPrivateBooking(
    input: Idempotent & { bookingId: PrivateBookingId; reason: string },
  ): Promise<PrivateBookingView>;
  /**
   * The athlete(s) did not come — the coach (his own) or staff, after the start. The academy's
   * `privateSessions.noShowFee` keeps (`full`) or cancels (`none`) the orders.
   */
  markPrivateNoShow(
    input: Idempotent & { bookingId: PrivateBookingId },
  ): Promise<PrivateBookingView>;
  /**
   * A guardian (for his own children) or adult athlete asks a coach from the offer list for a
   * session at one of 1–3 preferred times. Nothing is booked or priced until staff propose a
   * time and the family accepts it.
   */
  requestPrivateSession(
    input: Idempotent & {
      staffId: Id<"staff">;
      athleteIds: readonly Id<"athlete">[];
      preferredSlots: readonly Iso[];
      durationMinutes: number;
      note?: string | null;
    },
  ): Promise<PrivateBookingView>;
  /** Staff pick one of the request's preferred times (checked against availability, priced). */
  proposePrivateSession(
    input: Idempotent & { bookingId: PrivateBookingId; startsAt: Iso },
  ): Promise<PrivateBookingView>;
  /**
   * The family accepts the proposed time: booked, and the invoice raised when priced. `priceSeen` is
   * the `ownPrice` the family was shown: when it is sent and the caller's price is now different (or
   * in another currency) the server refuses with `scheduling_private_session_price_changed`
   * (`failed_precondition`) before anything is booked or invoiced. Absent: accepted as before. The
   * server still computes every amount; the number is only compared.
   */
  acceptPrivateSession(
    input: Idempotent & { bookingId: PrivateBookingId; priceSeen?: Money },
  ): Promise<PrivateBookingView>;
  /**
   * Set a coach's weekly availability (branch-local windows, no overlaps on a day) and hourly
   * rate (integer minor units). Who books (`facilities.book`) sets them; a coach with no
   * windows takes no private sessions.
   */
  savePrivateCoach(
    input: Idempotent & {
      staffId: Id<"staff">;
      availability: readonly { weekday: number; from: string; to: string }[];
      hourlyRate: Money;
    },
  ): Promise<PrivateCoachView>;
  /**
   * A coach sets his own weekly windows (spec 057 V.37); staff with `facilities.book` may too.
   * The rate is kept. Anyone else gets `not_found`.
   */
  savePrivateAvailability(
    input: Idempotent & {
      staffId: Id<"staff">;
      availability: readonly { weekday: number; from: string; to: string }[];
    },
  ): Promise<PrivateCoachView>;
  /** The coach's current and upcoming days away (the coach himself or `facilities.book`). */
  availabilityExceptions(input: { staffId: Id<"staff"> }): Promise<AvailabilityExceptions>;
  /** Mark whole local days away; existing bookings are kept (staff move them). */
  addAvailabilityException(
    input: Idempotent & {
      staffId: Id<"staff">;
      from: string;
      until: string;
      reason: AvailabilityExceptionReason;
    },
  ): Promise<AvailabilityExceptions>;
  /** Remove a day-away entry: he is available again. */
  removeAvailabilityException(
    input: Idempotent & { staffId: Id<"staff">; id: string },
  ): Promise<AvailabilityExceptions>;
}

/** Price for a booking: the hourly rate × hours, +50% per extra athlete (domain rule). */
export { privateSessionPrice } from "@academorix/domain";
