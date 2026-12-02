import {
  capacityProblem,
  seatRefusal,
  seatsLeft,
  type SessionBookingRefusal,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { api, APIError, ErrCode, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { commerce, tenancy } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { billingPausedNow } from "#lib/billing-pause";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { readOnlyError } from "#lib/read-only";
import {
  sessionBookingRelease,
  type SessionBookingReleaseV1,
} from "../../../../../../pay/commerce/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { sessionBookingChanged } from "../../../infra/topics";
import {
  EventRow,
  RosterRow,
  SessionBookingRow,
  type Event,
  type SessionBooking,
} from "../../../database/entities/entities";
import { callerLinks } from "../services/model.service";
import { liveOffers, offerFreeSeats } from "./waitlist.action";
import {
  fundingSession,
  fundsBookings,
  guestVisit,
  liveCount,
  manages,
  mayActFor,
  rosterNames,
} from "../services/booking-shared.service";
import { getOrm } from "../../../database/orm";
import { gate } from "../functions/gate.function";

/*
 * Session bookings (spec 058 E.11): a session marked `bookable` takes seats up to its optional
 * `capacity`.
 *
 *   PUT  /events/:id/booking              open / close booking and set the seat limit (events.manage)
 *   GET  /events/:id/bookings             seats + the live bookings the caller may see
 *   POST /events/:id/bookings             book one athlete (a guardian for their child, or staff)
 *   PUT  /session-bookings/:id/cancel     release the seat before the session starts (a family's
 *                                         own cancel stays open while the academy is read-only:
 *                                         tag `family-release`, owner decision D5)
 *   GET  /internal/scheduling/session-bookings/:id/athlete   the booking's athlete (internal, read-only)
 *
 * The last seat goes to exactly one caller: `bookSession` locks the session row (FOR UPDATE),
 * counts the live bookings and inserts in one transaction; a unique index keeps one live
 * booking per athlete per session. The booking row carries the request's Idempotency-Key, so a
 * retry after a lost reply returns the same booking.
 *
 * Funding (spec 058 E.10, §5.3), when the academy's `booking.funding` is `entitlements`: after
 * the seat check, still inside the transaction that holds the session row, commerce reserves the
 * units (a `held` funding keyed on the booking). A refusal there rolls the seat back. After the
 * commit commerce confirms the hold; if that call is lost, `session-booking-changed` (booked)
 * confirms it, and a booking that never committed leaves a hold the sweeper releases. A cancel
 * releases or forfeits by the policy locked on the funding (commerce's subscriber).
 *
 *   GET  /events/:id/bookings/quote       what would fund this booking, before confirming (AC-10)
 *
 * Guest athletes (spec 058 E.21): a child registered as a guest by people (`POST
 * /people/athletes/guest`) may book without a roster place until the end of their visit, when the
 * academy funds bookings. Commerce funds them by PAYG or a pack they bought, never an allowance.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface SessionSeatsWire {
  eventId: string;
  bookable: boolean;
  /** null = no seat limit. */
  capacity: number | null;
  booked: number;
  /** null = no seat limit. */
  left: number | null;
}

export interface SessionBookingWire {
  id: string;
  eventId: string;
  athleteId: string;
  athleteName: string;
  status: "booked" | "cancelled";
  bookedAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  /**
   * Online PAYG payment still owed: a held place or an attended session kept by staff.
   * Set on booking lists (`GET /events/:id/bookings`); absent on other answers.
   */
  waitingForPayment?: BookingPaymentDueWire | null;
}

/**
 * Owner decision D4: a pay-as-you-go booking the academy takes "online at booking" is paid before
 * it is confirmed. The seat is held while the family pays this invoice in the app's payment sheet;
 * paid → commerce confirms it, not paid by `payBy` (or the payment failed) → the seat is released.
 */
export interface BookingPaymentDueWire {
  /** inv_… — pay it with the ordinary invoice payment flow. */
  invoiceId: string;
  /** The invoice total (VAT included), integer minor units. */
  amountMinor: number;
  currency: string;
  /** Hold expiry, or the invoice due date when `attended` is true (no seat release). */
  payBy: string;
  /** Staff kept an attended session whose invoice is still owed; absent for a held place. */
  attended?: boolean;
}

/** `POST /events/:id/bookings`: the booking, and the payment it waits for (D4), if any. */
export interface BookedSessionWire extends SessionBookingWire {
  paymentDue: BookingPaymentDueWire | null;
  /** Item 7: a desk pay-as-you-go booking collected at the desk — the invoice to take now. */
  invoiceToCollect: { invoiceId: string; amountMinor: number; currency: string } | null;
}

export interface SessionBookingsWire {
  seats: SessionSeatsWire;
  bookings: SessionBookingWire[];
  can: { manage: boolean };
}

const REFUSAL: Record<SessionBookingRefusal, string> = {
  not_bookable: "This session doesn't take bookings",
  not_scheduled: "This session is no longer running",
  started: "This session has already started",
  already_booked: "This athlete is already booked on this session",
  full: "This session is full",
};

/**
 * After commit: commerce applies the booking's locked policy to its units (spec 058 E.15).
 * `fundedNotice`: commerce's funded-booking notice tells the family, not the seat notice (one
 * notice per booking; see `SessionBookingChangedV1`). A cancel carries the academy's billing pause
 * at the cancel (D5 / D6), so a late cancel while paused raises no new charge.
 */
const publishBookingChange = async (
  tenantId: string,
  b: SessionBooking,
  e: Event,
  fundedNotice: boolean,
) => {
  const billingPaused =
    b.status === "cancelled" && fundedNotice
      ? await billingPausedNow((r) => tenancy.planState(r), tenantId)
      : undefined;
  return sessionBookingChanged.publish({
    version: 1,
    dedupeKey: `session-booking.${b.status}:${b.id}`,
    tenantId,
    bookingId: b.id,
    eventId: b.eventId,
    athleteId: b.athleteId,
    scopePath: b.scopePath,
    kind: b.status === "cancelled" ? "cancelled" : "booked",
    startsAt: e.startsAt.toISOString(),
    at: (b.cancelledAt ?? b.createdAt).toISOString(),
    fundedNotice,
    ...(billingPaused !== undefined ? { billingPaused } : {}),
    occurredAt: new Date().toISOString(),
  });
};

export const seatsWire = (e: Event, booked: number): SessionSeatsWire => ({
  eventId: e.id,
  bookable: e.bookable,
  capacity: e.capacity ?? null,
  booked,
  left: seatsLeft(e.capacity ?? null, booked),
});

const bookingWire = (
  b: SessionBooking,
  names: ReadonlyMap<string, string>,
): SessionBookingWire => ({
  id: b.id,
  eventId: b.eventId,
  athleteId: b.athleteId,
  athleteName: names.get(b.athleteId) ?? "Unknown",
  status: b.status === "cancelled" ? "cancelled" : "booked",
  bookedAt: b.createdAt.toISOString(),
  cancelledAt: b.cancelledAt?.toISOString() ?? null,
  cancelReason: b.cancelReason ?? null,
});

// --- settings -----------------------------------------------------------------------------------

interface BookingSettingsRequest extends Idem {
  id: string;
  bookable: boolean;
  /** null = no seat limit. */
  capacity: number | null;
}

/** `PUT /events/:id/booking` — open / close booking and set the seat limit. events.manage. */
export const setSessionBooking = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/events/:id/booking" },
  async (req: BookingSettingsRequest): Promise<SessionSeatsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("event", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setSessionBooking",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const e = await em.findOne(
              EventRow,
              { id: req.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE, filters: { scope: false } },
            );
            if (!e) throw coded.notFound("scheduling_session_not_found", "session not found");
            if (!manages(a, e))
              throw coded.permissionDenied(
                "scheduling_only_managers_set_bookings",
                "only managers set bookings",
              );
            if (e.status !== "scheduled")
              throw coded.failedPrecondition(
                "scheduling_this_session_is_already",
                `this session is already ${e.status}`,
              );
            const booked = await liveCount(em, e.id);
            const problem = capacityProblem(req.capacity, booked);
            if (problem) throw coded.invalidArgument("scheduling_invalid_argument", problem);
            const before = { bookable: e.bookable, capacity: e.capacity ?? null };
            e.bookable = req.bookable;
            e.capacity = req.capacity;
            e.updatedAt = new Date();
            await em.flush();
            return { e, booked, before };
          });
          await recordAudit(a, a.tenantID, {
            action: "session.booking_settings_saved",
            scopePath: out.e.scopePath,
            target: { type: "session", id: out.e.id, label: out.e.title, eventId: out.e.id },
            changes: [
              {
                field: "bookable",
                before: out.before.bookable,
                after: req.bookable,
                class: "public",
              },
              {
                field: "capacity",
                before: out.before.capacity,
                after: req.capacity,
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          // A raised seat limit (or reopened booking) offers places to the waitlist.
          await offerFreeSeats(a.tenantID, out.e.id).catch(() => undefined);
          return seatsWire(out.e, out.booked);
        },
      );
    }),
);

// --- list ---------------------------------------------------------------------------------------

/** `GET /events/:id/bookings` — managers see every live booking; families their own children's. */
export const sessionBookings = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/events/:id/bookings" },
  async (req: { id: string }): Promise<SessionBookingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("event", req.id);
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const e = await em.findOne(
          EventRow,
          { id: req.id as never },
          { filters: { scope: false } },
        );
        if (!e) throw coded.notFound("scheduling_session_not_found", "session not found");
        const manage = manages(a, e);
        const links = manage ? null : await callerLinks(em, a);
        const own = new Set([
          ...(links?.childIds ?? []),
          ...(links?.athleteId ? [links.athleteId] : []),
        ]);
        if (!manage && !can(a, "console.access", e.scopePath) && !own.size)
          throw coded.notFound("scheduling_session_not_found", "session not found");
        const live = await em.find(
          SessionBookingRow,
          { eventId: e.id as never, status: "booked" },
          { filters: { scope: false }, orderBy: { createdAt: "asc" } },
        );
        const visible = manage ? live : live.filter((b) => own.has(b.athleteId));
        const names = await rosterNames(
          em,
          e.teamId,
          visible.map((b) => b.athleteId),
        );
        return {
          seats: seatsWire(e, live.length),
          bookings: visible.map((b) => bookingWire(b, names)),
          can: { manage },
        };
      });
      // Item 12: which of these bookings still wait for their payment (asked after the read).
      const ids = out.bookings.map((b) => b.id);
      const waiting =
        ids.length && (await fundsBookings(a.tenantID).catch(() => false))
          ? await commerce
              .bookingsAwaitingPayment({ bookingIds: ids })
              .then((r) => r.waiting)
              .catch(() => [])
          : [];
      const byId = new Map(waiting.map(({ bookingId, ...due }) => [bookingId, due]));
      return {
        ...out,
        bookings: out.bookings.map((b) => ({ ...b, waitingForPayment: byId.get(b.id) ?? null })),
      };
    }),
);

// --- book ---------------------------------------------------------------------------------------

interface BookSessionRequest extends Idem {
  id: string;
  athleteId: string;
  /** The family agreed to pay as they go if no allowance or credits cover the session. */
  paygAuthorized?: boolean;
  /** The family's pick (egr_… or "payg"), honoured only when the academy allows the override. */
  prefer?: string | null;
  /** A promotion code for a pay-as-you-go booking (spec 058 E.35). */
  promoCode?: string | null;
  /**
   * What this app can do (billing day 1, B2). `pay_sheet`: it opens the payment sheet for the
   * answer's `paymentDue`. Without it, an academy taking pay as you go online refuses PAYG with
   * `commerce_update_app_to_pay` ("Update the app to pay for this session").
   */
  clientCaps?: string[];
  /**
   * Staff only (billing day 1, item 7): book pay as you go FOR a family — `desk` collects now
   * (the answer's `invoiceToCollect`: cash, card terminal or a card link), `arrival` when the child
   * is marked present. With `payerUserId` (a guardian of the child); `desk` without one is a
   * visitor paying on the spot.
   */
  paygCollect?: "desk" | "arrival";
  /** Staff only: the paying guardian (usr_…) of a desk pay-as-you-go booking. */
  payerUserId?: string;
}

/**
 * `POST /events/:id/bookings` — one athlete on the session's team takes a seat. Locks the
 * session row, checks bookable / scheduled / not started / not already booked / a seat left,
 * then inserts. Refusals are `failed_precondition` with a stable message.
 */
export const bookSession = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/events/:id/bookings" },
  async (req: BookSessionRequest): Promise<BookedSessionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("event", req.id);
      fromPublicId("athlete", req.athleteId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "bookSession",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          let invoiceToCollect: BookedSessionWire["invoiceToCollect"] = null;
          const out = await withTenant(orm, a, async (em) => {
            const resumed = await em.findOne(
              SessionBookingRow,
              { idempotencyKey: req.idempotencyKey },
              { filters: { scope: false } },
            );
            if (resumed) {
              if (resumed.eventId !== req.id || resumed.athleteId !== req.athleteId)
                throw coded.invalidArgument(
                  "scheduling_this_idempotency_key_was_used",
                  "this Idempotency-Key was used for another booking",
                );
              const e = await em.findOneOrFail(
                EventRow,
                { id: resumed.eventId as never },
                { filters: { scope: false } },
              );
              if (!(await mayActFor(em, a, e, resumed.athleteId)))
                throw coded.notFound("scheduling_session_not_found", "session not found");
              const names = await rosterNames(em, e.teamId, [resumed.athleteId]);
              return { b: resumed, e, names, created: false, funded: false, resumed: true };
            }
            // The seat check and the insert are atomic: one booking at a time per session.
            const e = await em.findOne(
              EventRow,
              { id: req.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE, filters: { scope: false } },
            );
            if (!e) throw coded.notFound("scheduling_session_not_found", "session not found");
            if (!(await mayActFor(em, a, e, req.athleteId)))
              throw coded.permissionDenied(
                "scheduling_you_can_only_book_for_your",
                "you can only book for your own children",
              );
            const onTeam = await em.count(RosterRow, {
              teamId: e.teamId as never,
              athleteId: req.athleteId as never,
            });
            // E.21: a guest books without a roster place, within the visit and only when the
            // booking is paid for (a PAYG or single-pack guest never rides on an allowance).
            if (!onTeam) {
              const guest = await guestVisit(req.athleteId);
              if (!guest)
                throw coded.failedPrecondition(
                  "scheduling_this_athlete_is_not",
                  "This athlete isn't on the session's team",
                );
              if (!(await fundsBookings(a.tenantID)))
                throw coded.failedPrecondition(
                  "scheduling_guests_can_book_once_academy_takes_payment",
                  "Guests can book once the academy takes payment for sessions",
                );
              if (e.startsAt.toISOString().slice(0, 10) > guest.validUntil)
                throw coded.failedPrecondition(
                  "scheduling_this_guest_visit_ends_before_session",
                  "This guest's visit ends before the session",
                );
            }
            const live = await em.find(
              SessionBookingRow,
              { eventId: e.id as never, status: "booked" },
              { filters: { scope: false } },
            );
            // E.39: a live waitlist offer holds its seat; booking it is how the family accepts.
            const offers = await liveOffers(em, e.id);
            const mine = offers.find((w) => w.athleteId === req.athleteId) ?? null;
            const refusal = seatRefusal(
              {
                bookable: e.bookable,
                status: e.status,
                startsAt: e.startsAt,
                capacity: e.capacity ?? null,
                booked: live.length + offers.length - (mine ? 1 : 0),
                alreadyBooked: live.some((b) => b.athleteId === req.athleteId),
              },
              new Date(),
            );
            if (refusal)
              throw coded.failedPrecondition("scheduling_failed_precondition", REFUSAL[refusal]);
            const funded = await fundsBookings(a.tenantID);
            const b = em.create(SessionBookingRow, {
              // An offer's funding hold is keyed on this id: the reserve below finds it.
              id: mine?.heldBookingId ?? newPublicId("sessionBooking"),
              tenantId: a.tenantID,
              scopeId: e.scopeId,
              scopePath: e.scopePath,
              eventId: e.id,
              athleteId: req.athleteId,
              status: "booked",
              cancelReason: null,
              idempotencyKey: req.idempotencyKey,
              bookedBy: a.userID,
              cancelledBy: null,
              createdAt: new Date(),
              cancelledAt: null,
            });
            if (mine) {
              mine.status = "accepted";
              mine.bookingId = b.id as never;
              mine.updatedAt = new Date();
            }
            await em.flush();
            // Units are held before the seat commits; a refusal (no sessions left) rolls it back.
            const desk = manages(a, e);
            if (funded)
              invoiceToCollect = (
                await commerce.reserveFunding({
                  bookingId: b.id,
                  athleteId: b.athleteId,
                  // The desk books on the lot payer's behalf (or names the paying guardian for a desk
                  // pay-as-you-go booking); a family books as the payer.
                  // Review H1: the desk names a payer only for desk pay as you go.
                  payerUserId: desk
                    ? req.paygCollect
                      ? (req.payerUserId ?? null)
                      : null
                    : a.userID,
                  paygCollect: desk ? (req.paygCollect ?? null) : null,
                  session: await fundingSession(em, a.tenantID, e),
                  paygAuthorized: req.paygAuthorized === true,
                  prefer: req.prefer ?? null,
                  promoCode: req.promoCode ?? null,
                  clientCaps: req.clientCaps ?? [],
                })
              ).invoiceToCollect;
            const names = await rosterNames(em, e.teamId, [b.athleteId]);
            return { b, e, names, created: true, funded, resumed: false };
          });
          // D4: an online pay-as-you-go booking stays held until it is paid; commerce answers the
          // invoice to pay and the time the hold ends.
          let paymentDue: BookingPaymentDueWire | null = null;
          if (out.funded)
            paymentDue = await commerce
              .confirmFunding({ bookingId: out.b.id })
              .then((f) => f.paymentDue)
              .catch((err: unknown) => {
                // The booked event below confirms the hold instead.
                warn("funding confirm deferred to the booking event", {
                  booking: out.b.id,
                  error: err instanceof Error ? err.message : "unknown",
                });
                return null;
              });
          // S9: a retried request that finds its booking made answers the same payment, read
          // fresh from commerce (not the first confirm's stored answer).
          if (out.resumed && (await fundsBookings(a.tenantID).catch(() => false)))
            paymentDue = await commerce
              .bookingPaymentDue({ bookingId: out.b.id })
              .then((r) => r.paymentDue)
              .catch(() => null);
          if (out.created) await publishBookingChange(a.tenantID, out.b, out.e, out.funded);
          if (out.created)
            await recordAudit(a, a.tenantID, {
              action: "session_booking.created",
              scopePath: out.b.scopePath,
              target: {
                type: "session_booking",
                id: out.b.id,
                label: out.e.title,
                athleteId: out.b.athleteId,
                eventId: out.b.eventId,
              },
              changes: [{ field: "status", after: "booked", class: "public" }],
              idempotencyKey: req.idempotencyKey,
              dedupeKey: `session_booking.created:${out.b.id}`,
            });
          return { ...bookingWire(out.b, out.names), paymentDue, invoiceToCollect };
        },
      );
    }),
);

// --- quote (spec 058 AC-10) ---------------------------------------------------------------------

export interface BookingFundingDrawWire {
  grantId: string;
  units: number;
}

/** One source the family may pick when the academy allows it (spec 058 E.24). */
export interface BookingFundingOptionWire {
  /** What `prefer` takes back: egr_… or "payg". */
  prefer: string;
  source: "allowance" | "credits" | "payg";
  /** The lot's kind (allowance, pack, make_up …); null for pay as you go. */
  grantSource: string | null;
  units: number;
  available: number;
  expiresOn: string | null;
  amountMinor: number | null;
  currency: string | null;
}

/** What would fund the booking: the same answer commerce's reserve will act on. */
export interface BookingFundingQuoteWire {
  source: "allowance" | "credits" | "payg" | "none";
  reason: "no_eligible_source" | "payg_not_allowed" | null;
  draws: BookingFundingDrawWire[];
  units: number;
  amountMinor: number | null;
  currency: string | null;
  paygRateId: string | null;
  remainingAfter: number;
  cancelDeadline: string;
  override: boolean;
  /** PAYG: the price before the sibling discount and the promotion. */
  listMinor: number | null;
  siblingMinor: number;
  promotionMinor: number;
  /** Why a typed promotion code doesn't apply; null when it does (or none was typed). */
  promotionMessage: string | null;
  /** The academy lets the family pick the source (`funding.parentOverride`). */
  parentOverride: boolean;
  /** The eligible sources, in the funding order; empty unless `parentOverride`. */
  options: BookingFundingOptionWire[];
  /**
   * The family may choose "Pay for this session": the academy's policy allows pay as you go
   * (online at booking, or unpaid bookings permitted), a rate prices this session and, for online
   * payment, the academy can take payments now. False: show no pay-as-you-go switch.
   */
  paygAvailable: boolean;
  /** When pay as you go is paid: `online` before the booking is confirmed, else later. */
  paygMode: "online" | "on_arrival" | "invoice_after";
  /** Item 9: the pay-as-you-go price as the family sees it (VAT included and its part), or null. */
  familyPrice: {
    vatIncluded: boolean;
    rateBps: number;
    amountMinor: number;
    netMinor: number;
    vatMinor: number;
    totalMinor: number;
    currency: string;
  } | null;
}

export interface SessionBookingQuoteWire {
  /** false: the academy doesn't fund bookings from session entitlements (a seat only). */
  funded: boolean;
  seats: SessionSeatsWire;
  quote: BookingFundingQuoteWire | null;
}

interface QuoteRequest {
  id: string;
  athleteId: string;
  paygAuthorized?: boolean;
  prefer?: string;
  promoCode?: string;
  /** What this app can do (B2): `pay_sheet` lets online pay as you go show as available. */
  clientCaps?: string[];
  /** Staff only (item 7): quote a desk pay-as-you-go booking — how it is collected, and who pays. */
  paygCollect?: "desk" | "arrival";
  payerUserId?: string;
}

/**
 * `GET /events/:id/bookings/quote?athleteId=` — the funding source, units or price, units left
 * after and the cancellation deadline, before the family confirms. The same people who may book.
 */
export const sessionBookingQuote = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/events/:id/bookings/quote" },
  async (req: QuoteRequest): Promise<SessionBookingQuoteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("event", req.id);
      fromPublicId("athlete", req.athleteId);
      const orm = await getOrm();
      const found = await withTenant(orm, a, async (em) => {
        const e = await em.findOne(
          EventRow,
          { id: req.id as never },
          { filters: { scope: false } },
        );
        if (!e || !(await mayActFor(em, a, e, req.athleteId)))
          throw coded.notFound("scheduling_session_not_found", "session not found");
        return {
          e,
          booked: await liveCount(em, e.id),
          session: await fundingSession(em, a.tenantID, e),
        };
      });
      const seats = seatsWire(found.e, found.booked);
      if (!(await fundsBookings(a.tenantID))) return { funded: false, seats, quote: null };
      const desk = manages(a, found.e);
      const quote = await commerce.quoteFunding({
        athleteId: req.athleteId,
        payerUserId: desk ? (req.paygCollect ? (req.payerUserId ?? null) : null) : a.userID,
        paygCollect: desk ? (req.paygCollect ?? null) : null,
        session: found.session,
        paygAuthorized: req.paygAuthorized === true,
        prefer: req.prefer ?? null,
        promoCode: req.promoCode ?? null,
        clientCaps: req.clientCaps ?? [],
      });
      return { funded: true, seats, quote };
    }),
);

// --- cancel -------------------------------------------------------------------------------------

/**
 * `PUT /session-bookings/:id/cancel` — release the seat before the session starts (the same
 * people who book). Cancelling a cancelled booking is a no-op. `session-booking-changed`
 * carries the cancel time; commerce applies the late-cancel rule of the locked policy version.
 *
 * Owner decision D5 (2026-11-14): a family may cancel its own booking while the academy is
 * read-only. The `family-release` tag lifts the read-only refusal for this endpoint only
 * (`platform/service-kit/read-only.ts`); here a manager's cancel is refused again while read-only, so the tag opens
 * nothing but a family's own release. Commerce then only releases or credits: a late cancel while
 * the academy's billing is paused raises no new charge (a pay-as-you-go session is held for staff).
 */
export const cancelSessionBooking = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/session-bookings/:id/cancel",
    tags: ["family-release"],
  },
  async (req: Idem & { id: string; reason?: string }): Promise<SessionBookingWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("sessionBooking", req.id);
      const reason = req.reason?.trim() || null;
      if (reason && reason.length > 500)
        throw coded.invalidArgument("scheduling_keep_reason_short", "Keep the reason short");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelSessionBooking",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const b = await em.findOne(
              SessionBookingRow,
              { id: req.id as never },
              { filters: { scope: false } },
            );
            const e = b
              ? await em.findOne(
                  EventRow,
                  { id: b.eventId as never },
                  { lockMode: LockMode.PESSIMISTIC_WRITE, filters: { scope: false } },
                )
              : null;
            if (!b || !e || !(await mayActFor(em, a, e, b.athleteId)))
              throw coded.notFound("scheduling_booking_not_found", "booking not found");
            // D5: only a family's own cancel is open while read-only, never a manager's.
            if (a.tenantReadOnly === true && manages(a, e)) throw readOnlyError();
            const names = await rosterNames(em, e.teamId, [b.athleteId]);
            if (b.status === "cancelled") return { b, e, names, changed: false };
            if (e.startsAt.getTime() <= Date.now())
              throw coded.failedPrecondition(
                "scheduling_this_session_has_already_started_2",
                "This session has already started",
              );
            b.status = "cancelled";
            b.cancelReason = reason;
            b.cancelledBy = a.userID;
            b.cancelledAt = new Date();
            await em.flush();
            return { b, e, names, changed: true };
          });
          // Units back now (or the locked late-cancel rule), so the family sees the result; the
          // booking event applies the same keyed release if this call is lost.
          let funded = out.changed && (await fundsBookings(a.tenantID).catch(() => false));
          if (funded)
            await commerce
              .releaseFunding({ bookingId: out.b.id, cancelled: true })
              .catch((err: unknown) => {
                // No funding: booked as a seat only (before the academy funded bookings), so the
                // seat notice tells the family.
                if (err instanceof APIError && err.code === ErrCode.NotFound) {
                  funded = false;
                  return;
                }
                warn("funding release deferred to the booking event", {
                  booking: out.b.id,
                  error: err instanceof Error ? err.message : "unknown",
                });
              });
          if (out.changed) await publishBookingChange(a.tenantID, out.b, out.e, funded);
          // E.39: the freed seat goes to the first family waiting.
          if (out.changed)
            await offerFreeSeats(a.tenantID, out.e.id).catch((err: unknown) =>
              warn("waitlist offer deferred to the sweeper", {
                event: out.e.id,
                error: err instanceof Error ? err.message : "unknown",
              }),
            );
          if (out.changed)
            await recordAudit(a, a.tenantID, {
              action: "session_booking.cancelled",
              scopePath: out.b.scopePath,
              target: {
                type: "session_booking",
                id: out.b.id,
                label: out.e.title,
                athleteId: out.b.athleteId,
                eventId: out.b.eventId,
              },
              changes: [{ field: "status", before: "booked", after: "cancelled", class: "public" }],
              ...(reason ? { reason } : {}),
              idempotencyKey: req.idempotencyKey,
              dedupeKey: `session_booking.cancelled:${out.b.id}`,
            });
          return bookingWire(out.b, out.names);
        },
      );
    }),
);

/**
 * Internal (the assistant's MCP `cancel_booking`, C9): which athlete a booking is for, so the
 * child's AI consent is checked before a cancel is offered or run. Read-only, as the caller: the
 * people who may cancel the booking get an answer, anyone else not_found (another family's
 * booking is indistinguishable from none).
 */
export const sessionBookingAthlete = api(
  {
    expose: false,
    auth: true,
    method: "GET",
    path: "/internal/scheduling/session-bookings/:id/athlete",
  },
  async (req: { id: string }): Promise<{ athleteId: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("sessionBooking", req.id);
      return withTenant(await getOrm(), a, async (em) => {
        const b = await em.findOne(
          SessionBookingRow,
          { id: req.id as never },
          { filters: { scope: false } },
        );
        const e = b
          ? await em.findOne(EventRow, { id: b.eventId as never }, { filters: { scope: false } })
          : null;
        if (!b || !e || !(await mayActFor(em, a, e, b.athleteId)))
          throw coded.notFound("scheduling_booking_not_found", "booking not found");
        return { athleteId: b.athleteId };
      });
    }),
);

// --- system release (spec 058 E.40) -------------------------------------------------------------

/**
 * Internal (commerce's dunning): of these bookings, the ones still booked on a session that
 * hasn't started. Read-only — commerce releases their funding first, then cancels them here.
 */
export const futureBookingsInternal = api(
  { expose: false, method: "POST", path: "/internal/scheduling/bookings/future" },
  async (req: {
    tenantId: string;
    bookingIds: string[];
  }): Promise<{ bookingIds: string[]; starts: { bookingId: string; startsAt: string }[] }> =>
    guard(async () => {
      if (!req.bookingIds.length) return { bookingIds: [], starts: [] };
      const live = await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.find(
          SessionBookingRow,
          { id: { $in: req.bookingIds as never[] }, status: "booked" },
          { filters: { scope: false } },
        );
        const events = new Map(
          (
            await em.find(
              EventRow,
              { id: { $in: [...new Set(rows.map((b) => b.eventId))] as never[] } },
              { filters: { scope: false } },
            )
          ).map((e) => [e.id as string, e]),
        );
        const now = Date.now();
        return rows
          .map((b) => ({ b, at: events.get(b.eventId)?.startsAt ?? null }))
          .filter((x): x is { b: SessionBooking; at: Date } => !!x.at && x.at.getTime() > now);
      });
      return {
        bookingIds: live.map((x) => x.b.id),
        // Spec 058 E.37: a freeze releases the ones inside its window.
        starts: live.map((x) => ({ bookingId: x.b.id, startsAt: x.at.toISOString() })),
      };
    }),
);

/**
 * Cancel these live bookings (a system release): started sessions are left alone; each cancel
 * publishes `session-booking-changed` (commerce has already settled the funding, so the late-cancel
 * rule doesn't apply) with the seat notice, and the freed seats go to the waitlist. Idempotent: a
 * booking already cancelled is skipped.
 */
export async function cancelBookingsFor(
  tenantId: string,
  bookingIds: readonly string[],
  reason: string,
): Promise<string[]> {
  if (!bookingIds.length) return [];
  const done = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const out: { b: SessionBooking; e: Event }[] = [];
    for (const b of await em.find(
      SessionBookingRow,
      { id: { $in: bookingIds as never[] }, status: "booked" },
      { filters: { scope: false } },
    )) {
      const e = await em.findOne(
        EventRow,
        { id: b.eventId as never },
        { lockMode: LockMode.PESSIMISTIC_WRITE, filters: { scope: false } },
      );
      if (!e || e.startsAt.getTime() <= Date.now()) continue;
      b.status = "cancelled";
      b.cancelReason = reason.slice(0, 500);
      b.cancelledAt = new Date();
      out.push({ b, e });
    }
    await em.flush();
    return out;
  });
  // Commerce released these fundings itself (no per-booking notice): the seat notice tells
  // the family the seat is gone.
  for (const { b, e } of done) await publishBookingChange(tenantId, b, e, false);
  for (const id of new Set(done.map((x) => x.e.id)))
    await offerFreeSeats(tenantId, id).catch(() => undefined);
  return done.map((x) => x.b.id);
}

/**
 * Internal (commerce's dunning): cancel these bookings because the membership funding them was
 * suspended. Started sessions are left alone; each cancel publishes `session-booking-changed`
 * (commerce has already released the funding, so the late-cancel rule doesn't apply).
 */
export const cancelBookingsInternal = api(
  { expose: false, method: "POST", path: "/internal/scheduling/bookings/cancel" },
  async (req: {
    tenantId: string;
    bookingIds: string[];
    reason: string;
  }): Promise<{ cancelled: string[] }> =>
    guard(async () => ({
      cancelled: await cancelBookingsFor(req.tenantId, req.bookingIds, req.reason),
    })),
);

/**
 * Billing day 1 (D4 / S4): commerce's hold on an online pay-as-you-go booking ended unpaid — the
 * booking is cancelled and its seat goes back. Delivered from commerce's outbox (at least once,
 * retried on failure); cancelling an already cancelled booking does nothing.
 */
export async function onSessionBookingRelease(msg: SessionBookingReleaseV1): Promise<void> {
  await cancelBookingsFor(msg.tenantId, [msg.bookingId], msg.reason);
}

export const _sessionBookingRelease = new Subscription(
  sessionBookingRelease,
  "scheduling-session-booking-release",
  { handler: onSessionBookingRelease },
);
