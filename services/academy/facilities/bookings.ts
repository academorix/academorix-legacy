import {
  familyMayCancel,
  initialBookingStatus,
  publicRulesOf,
  resourcesOverlap,
  type FacilityBookingKind,
  type Id,
} from "@academorix/domain";
import { newPublicId, withScope, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  bookingOf,
  bookingView,
  checkDraftShape,
  checkWire,
  labelOf,
  loadCtx,
  lock,
  preview,
  publishOccupancy,
  requireMember,
  resolveCustomer,
  type Ctx,
} from "./context";
import { BookingRow, type Booking } from "./entities";
import { bookingCancelled, bookingCreated } from "./events";
import { getOrm } from "./orm";
import { readFacilitySettings } from "./settings";
import type { BookingCheckWire, BookingDraftWire, BookingViewWire, QuoteWire } from "./wire";

/*
 * The booking endpoints written by hand, and the steps they share (create, cancel, and what
 * follows each: occupancy, the booking events, the audit line, the live notice). They stay by
 * hand because the audit line is recorded after the commit with a `dedupeKey` of its own and
 * several steps follow the transaction (see handWritten in service.declaration.ts).
 */

interface BookingsQuery {
  from: Query<"from">;
  to: Query<"to">;
  resourceId?: Query<"resourceId">;
  branchScopeId?: Query<"branchScopeId">;
  status?: Query<"status">;
  kind?: Query<"kind">;
}

/** Bookings under the caller's grants in a window. `facilities.view`. */
export const facilityBookings = api(
  { expose: true, auth: true, method: "GET", path: "/facilities/bookings" },
  async (q: BookingsQuery): Promise<{ items: BookingViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "facilities.view", null);
      const from = new Date(q.from);
      const to = new Date(q.to);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from)
        throw coded.invalidArgument(
          "facilities_valid_date_range_is_required",
          "a valid date range is required",
        );
      const orm = await getOrm();
      const c = await withTenant(orm, a, (em) => loadCtx(em, a, from, from));
      return withScope(orm, a, async (em) => {
        const rows = await em.find(
          BookingRow,
          {
            startsAt: { $lt: to },
            endsAt: { $gt: from },
            ...(q.status ? { status: q.status } : {}),
            ...(q.kind ? { kind: q.kind } : {}),
            ...(q.branchScopeId ? { scopeId: q.branchScopeId as never } : {}),
          },
          { orderBy: { startsAt: "asc" }, limit: 500 },
        );
        return {
          items: rows
            .filter(
              (b) =>
                !q.resourceId ||
                resourcesOverlap(
                  b.resourceId as Id<"resource">,
                  q.resourceId as Id<"resource">,
                  c.resources,
                ),
            )
            .map((b) => bookingView(c, b, a)),
        };
      });
    }),
);

/** What a booking would hit, and its price (no writes). `facilities.book`. */
export const previewFacilityBooking = api(
  { expose: true, auth: true, method: "POST", path: "/facilities/bookings/preview" },
  async (
    d: BookingDraftWire,
  ): Promise<{
    check: BookingCheckWire;
    quote: QuoteWire | null;
    label: string;
    /** The refundable deposit this hire would carry, integer minor units (0 = none). */
    depositMinor: number;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "facilities.book", null);
      checkDraftShape(d);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const c = await loadCtx(em, a, new Date(d.start), new Date(d.end));
        const p = preview(c, d);
        return {
          check: checkWire(p.check),
          quote: p.quote as QuoteWire | null,
          label: labelOf(c, p.r),
          depositMinor: p.depositMinor,
        };
      });
    }),
);

async function createBooking(
  a: AuthData & { tenantID: string },
  d: BookingDraftWire,
  opts: { acknowledgeWarnings: boolean; source: "console" | "family"; idempotencyKey: string },
): Promise<BookingViewWire> {
  checkDraftShape(d);
  const title = d.title.trim();
  if (!title)
    throw coded.invalidArgument("facilities_give_booking_title", "give the booking a title");
  if (title.length > 120)
    throw coded.invalidArgument(
      "facilities_keep_title_under_120_characters",
      "keep the title under 120 characters",
    );
  if (d.kind !== "hold" && d.kind !== "hire")
    throw coded.invalidArgument("facilities_kind_is_hold_hire", "kind is hold | hire");
  const customer = resolveCustomer(d.customer, a, opts.source);
  if (d.kind === "hold" && customer.kind !== "internal")
    throw coded.invalidArgument(
      "facilities_hold_is_for_academy_use",
      "a hold is for academy use — hire it out instead",
    );
  if (d.kind === "hire" && customer.kind === "internal")
    throw coded.invalidArgument(
      "facilities_hire_needs_hirer",
      "a hire needs a hirer (a member or an external customer)",
    );
  const orm = await getOrm();
  const { row, view, label } = await withTenant(orm, a, async (em) => {
    await lock(em, a.tenantID);
    const c = await loadCtx(em, a, new Date(d.start), new Date(d.end));
    const p = preview(c, { ...d, title }, opts.source === "family");
    if (opts.source === "console") requirePermission(a, "facilities.book", p.r.scopePath);
    if (p.check.blocked)
      throw coded.failedPrecondition(
        "facilities_failed_precondition",
        p.check.reason ?? "this space can't be booked then",
      );
    if (p.check.needsAcknowledgement && !opts.acknowledgeWarnings)
      throw coded.failedPrecondition(
        "facilities_confirm_to_book_anyway",
        `confirm to book anyway: ${p.check.reason}`,
      );
    if (d.kind === "hire" && !p.quote && opts.source === "family")
      throw coded.failedPrecondition(
        "facilities_this_space_has_no_price_yet",
        "this space has no price yet",
      );
    const awaitsPayment =
      d.kind === "hire" &&
      customer.kind === "member" &&
      !!p.quote &&
      p.quote.totalMinor + p.depositMinor > 0;
    const row = em.create(BookingRow, {
      id: newPublicId("facilityBooking"),
      tenantId: a.tenantID as never,
      scopeId: p.r.branchScopeId as never,
      scopePath: p.r.scopePath,
      resourceId: p.r.id as never,
      kind: d.kind,
      status: initialBookingStatus(d.kind as FacilityBookingKind, awaitsPayment),
      title,
      startsAt: new Date(d.start),
      endsAt: new Date(d.end),
      headcount: d.headcount,
      customerKind: customer.kind,
      customerUserId: (customer.userId ?? null) as never,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: customer.phone,
      quote: p.quote,
      orderId: null,
      orderNumber: null,
      orderPaid: false,
      source: opts.source,
      createdBy: a.userID as never,
      createdAt: new Date(),
      cancelledAt: null,
      cancelReason: null,
      version: 1,
      seriesId: null,
      depositMinor: p.depositMinor,
      // A member pays the deposit on the hire's order; an external hirer's is taken at the desk.
      depositStatus: p.depositMinor > 0 ? (awaitsPayment ? "pending" : "held") : "none",
      depositSettledAt: null,
      depositSettledBy: null,
      depositNote: null,
    });
    await em.flush();
    return { row, view: bookingView(c, row, a), label: labelOf(c, p.r) };
  });
  await afterCreate(a, row, label);
  return view;
}

/** Occupancy, the booking-created event (commerce prices a member hire), audit, live change. */
export async function afterCreate(a: AuthData & { tenantID: string }, row: Booking, label: string) {
  await publishOccupancy(a, [row]);
  await bookingCreated.publish({
    version: 1,
    dedupeKey: `booking-created:${row.id}`,
    tenantId: a.tenantID,
    bookingId: row.id,
    resourceId: row.resourceId,
    kind: row.kind as "hold" | "hire",
    status: row.status,
    title: `${label} hire · ${row.title}`,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    headcount: row.headcount,
    customerKind: row.customerKind,
    customerUserId: row.customerUserId ?? null,
    quote: row.quote
      ? {
          currency: row.quote.currency,
          totalMinor: row.quote.totalMinor,
          minutes: row.quote.minutes,
        }
      : null,
    awaitsPayment: row.status === "pending_payment",
    depositMinor: row.depositMinor,
    occurredAt: new Date().toISOString(),
  });
  await recordAudit(a, a.tenantID, {
    action: "facility_booking.created",
    scopePath: row.scopePath,
    target: { type: "facility_booking", id: row.id, label: `${label} · ${row.title}` },
    changes: [
      {
        field: "span",
        after: { start: row.startsAt.toISOString(), end: row.endsAt.toISOString() },
        class: "public",
      },
      { field: "customer", after: row.customerKind, class: "internal" },
      { field: "quote", after: row.quote?.totalMinor ?? null, class: "public" },
      { field: "depositMinor", after: row.depositMinor, class: "public" },
    ],
    dedupeKey: `facility_booking.created:${row.id}`,
  });
  await announce(
    recordChanged.publish(
      recordChange(a.tenantID, row.scopePath, "facility_booking", row.id, "create"),
    ),
  );
}

/** Hold or hire a space (checked against sessions, blocks and hours). `facilities.book`. */
export const createFacilityBooking = api(
  { expose: true, auth: true, method: "POST", path: "/facilities/bookings" },
  async (
    req: BookingDraftWire & {
      idempotencyKey: Header<"Idempotency-Key">;
      acknowledgeWarnings: boolean;
    },
  ): Promise<BookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "facilities.book", null);
      const { idempotencyKey, acknowledgeWarnings, ...d } = req;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createFacilityBooking",
          key: idempotencyKey,
        },
        () => createBooking(a, d, { acknowledgeWarnings, source: "console", idempotencyKey }),
      );
    }),
);

export function cancelRow(b: Booking, reason: string) {
  if (b.status === "cancelled") return false;
  if (b.orderId && b.orderPaid)
    throw coded.failedPrecondition(
      "facilities_is_paid_refund_it",
      `${b.orderNumber ?? "the order"} is paid — refund it from the order, then cancel the booking`,
    );
  b.status = "cancelled";
  b.cancelledAt = new Date();
  b.cancelReason = reason;
  b.version += 1;
  // An unpaid deposit goes with the voided order; a held one stays to be released or kept.
  if (b.depositStatus === "pending") b.depositStatus = "none";
  return true;
}

export async function afterCancel(a: AuthData & { tenantID: string }, b: Booking, reason: string) {
  await bookingCancelled.publish({
    version: 1,
    dedupeKey: `booking-cancelled:${b.id}`,
    tenantId: a.tenantID,
    bookingId: b.id,
    orderId: b.orderId ?? null,
    reason,
    occurredAt: new Date().toISOString(),
  });
  await recordAudit(a, a.tenantID, {
    action: "facility_booking.cancelled",
    scopePath: b.scopePath,
    target: { type: "facility_booking", id: b.id, label: b.title },
    changes: [{ field: "status", after: "cancelled", class: "public" }],
    reason,
    dedupeKey: `facility_booking.cancelled:${b.id}`,
  });
  await announce(
    recordChanged.publish(
      recordChange(a.tenantID, b.scopePath, "facility_booking", b.id, "archive"),
    ),
  );
}

async function cancelBooking(
  a: AuthData & { tenantID: string },
  bookingId: string,
  reason: string,
  mayCancel: (b: Booking, c: Ctx) => void,
): Promise<BookingViewWire> {
  const orm = await getOrm();
  const { b, changed, view } = await withTenant(orm, a, async (em) => {
    const b = await em.findOne(BookingRow, { id: bookingId as never });
    if (!b) throw coded.notFound("facilities_booking_not_found", "booking not found");
    const c = await loadCtx(em, a, b.startsAt, b.endsAt);
    mayCancel(b, c);
    const changed = cancelRow(b, reason);
    await em.flush();
    return { b, changed, view: bookingView(c, b, a) };
  });
  if (changed) {
    await publishOccupancy(a, [b]);
    await afterCancel(a, b, reason);
  }
  return view;
}

/** Cancel a booking (a paid hire is refunded from its order first). `facilities.book`. */
export const cancelFacilityBooking = api(
  { expose: true, auth: true, method: "PUT", path: "/facilities/bookings/:bookingId/cancel" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    bookingId: string;
    reason: string;
  }): Promise<BookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const reason = req.reason.trim();
      if (!reason)
        throw coded.invalidArgument(
          "facilities_give_reason_hirer_sees",
          "give a reason — the hirer sees it",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelFacilityBooking",
          key: req.idempotencyKey,
        },
        () =>
          cancelBooking(a, req.bookingId, reason, (b) => {
            if (!a.grantedPaths.some((g) => b.scopePath === g || b.scopePath.startsWith(`${g}.`)))
              throw coded.notFound("facilities_booking_not_found", "booking not found");
            requirePermission(a, "facilities.book", b.scopePath);
          }),
      );
    }),
);

/** A member hire in the app: priced, and billed through a commerce order (booking-created). */
export const bookFacility = api(
  { expose: true, auth: true, method: "POST", path: "/facilities/book" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    resourceId: string;
    start: string;
    end: string;
    headcount: number;
    title?: string;
  }): Promise<BookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireMember(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "bookFacility",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const enabled = await withTenant(
            orm,
            a,
            async (em) => (await readFacilitySettings(em, a.tenantID)).publicBookingEnabled,
          );
          if (!enabled)
            throw coded.failedPrecondition(
              "facilities_your_academy_does_not_take_bookings",
              "your academy doesn't take bookings in the app",
            );
          return createBooking(
            a,
            {
              resourceId: req.resourceId,
              kind: "hire",
              title: req.title?.trim() || "Booking",
              start: req.start,
              end: req.end,
              headcount: req.headcount,
              customer: { kind: "member", userId: a.userID, name: a.displayName },
            },
            { acknowledgeWarnings: false, source: "family", idempotencyKey: req.idempotencyKey },
          );
        },
      );
    }),
);

/** A family cancels their own hire before the space's cut-off. */
export const cancelMyFacilityBooking = api(
  { expose: true, auth: true, method: "PUT", path: "/facilities/my-bookings/:bookingId/cancel" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    bookingId: string;
  }): Promise<BookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelMyFacilityBooking",
          key: req.idempotencyKey,
        },
        () =>
          cancelBooking(a, req.bookingId, "Cancelled by the family", (b, c) => {
            if (b.customerKind !== "member" || b.customerUserId !== a.userID)
              throw coded.notFound("facilities_booking_not_found", "booking not found");
            if (
              !familyMayCancel(
                bookingOf(b),
                publicRulesOf(b.resourceId as Id<"resource">, c.profiles),
                new Date(),
              )
            )
              throw coded.failedPrecondition(
                "facilities_it_s_too_close",
                "it's too close to the start to cancel in the app — call the academy",
              );
          }),
      );
    }),
);

// --- commerce's answers (internal) -------------------------------------------------------------------

/** commerce opened the order for a member hire (from `booking-created`). */
export const attachBookingOrder = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/facilities/bookings/order",
    tags: ["writes-as-caller"],
  },
  async (req: {
    bookingId: string;
    orderId: string;
    orderNumber: string;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const b = await em.findOne(BookingRow, { id: req.bookingId as never });
        if (!b) throw coded.notFound("facilities_booking_not_found", "booking not found");
        b.orderId = req.orderId;
        b.orderNumber = req.orderNumber;
        await em.flush();
        return { ok: true };
      });
    }),
);

/** The hire's order was paid: pending_payment → confirmed (idempotent). */
export const confirmBookingPayment = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/facilities/bookings/paid",
    tags: ["writes-as-caller"],
  },
  async (req: { bookingId: string }): Promise<{ status: string }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const b = await em.findOne(BookingRow, { id: req.bookingId as never });
        if (!b) throw coded.notFound("facilities_booking_not_found", "booking not found");
        const wasPending = b.status === "pending_payment";
        b.orderPaid = true;
        // The order carried the refundable deposit: it is now held until the hire ends.
        if (b.depositStatus === "pending") b.depositStatus = "held";
        if (wasPending) {
          b.status = "confirmed";
          b.version += 1;
        }
        await em.flush();
        if (wasPending) {
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, b.scopePath, "facility_booking", b.id, "update"),
            ),
          );
        }
        return { status: b.status };
      });
    }),
);
