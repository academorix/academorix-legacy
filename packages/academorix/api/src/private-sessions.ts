import type { Id, Iso, InvoiceStatus, Money, SportKey } from "@academorix/domain";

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

interface Idempotent {
  idempotencyKey: string;
}

export type PrivateBookingId = `pvb_${string}`;
/** `no_show` — the coach / desk marked that the athlete(s) did not come (§13.4). */
export type PrivateBookingStatus = "booked" | "completed" | "cancelled" | "no_show";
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
  price: Money | null;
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
   * The server's answer: `cancel` for staff and for the paying guardian before the start;
   * `markNoShow` for the session's coach or staff once it has started.
   */
  can: { cancel: boolean; markNoShow: boolean };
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
  can: { book: boolean; seePayments: boolean };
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
}

/** Price for a booking: the hourly rate × hours, +50% per extra athlete (domain rule). */
export { privateSessionPrice } from "@academorix/domain";
