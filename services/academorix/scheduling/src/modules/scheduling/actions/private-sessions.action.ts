import { randomUUID } from "node:crypto";

import {
  availabilityProblems,
  exceptionProblems,
  localDateOf,
  ownShare,
  PRIVATE_SESSION_CANCEL_HOURS_DEFAULT,
  PRIVATE_SESSION_DURATIONS,
  PRIVATE_SESSION_MAX_ATHLETES,
  privateCancelWindow,
  priceSeenMatches,
  privateSessionPrice,
  privateSessionShare,
  withinAvailability,
  zonedWallToUtc,
  type AvailabilityExceptionReason,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { commerce, people, safety, settings, tenancy } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import {
  blockedAudit,
  blockedStaff,
  noAdultAudit,
  requireAdultInCharge,
  requireStaffCleared,
  type ClearanceCall,
} from "#lib/staff-clearance";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  BusyRow,
  EventRow,
  PrivateBookingRow,
  PrivateCoachRow,
  TeamRow,
  type PrivateBooking,
  type PrivateCoach,
  type PrivateOrderJson,
  type Team,
} from "../../../database/entities/entities";
import { privateBookingChanged, type PrivateBookingChangedV1 } from "../../../infra/topics";
import { callerLinks, loadCalendar } from "../services/model.service";
import { getOrm } from "../../../database/orm";
import { gate } from "../functions/gate.function";

/*
 * Private sessions (Schedule › Private sessions, OPS 2026-10-03): 1:1 and small-group (≤ 4)
 * bookings with a coach inside his weekly availability (branch-local time, the tenant calendar's
 * zone) and clear of his other bookings, his scheduled sessions and his synced busy blocks.
 *
 *   GET  /private-sessions                   the board: coaches (team coaches; availability and
 *                                            rate from private_coach_profiles) and bookings
 *   POST /private-sessions/bookings          book (facilities.book on the coach's branch)
 *   PUT  /private-sessions/bookings/:id/cancel   staff, or the paying guardian (§13.4: free up to
 *                                            `privateSessions.cancelHoursBefore`; later is a late
 *                                            cancel — reason recorded, commerce keeps the order)
 *   PUT  /private-sessions/bookings/:id/no-show  the coach (his own) or staff, once it has started;
 *                                            `privateSessions.noShowFee` keeps (`full`) or
 *                                            cancels (`none`) the orders
 *   PUT  /private-sessions/coaches/:staffId  availability + hourly rate (facilities.book)
 *   PUT  /private-sessions/coaches/:staffId/availability  windows only: the coach himself (his
 *                                            person link) or facilities.book; the rate is kept
 *   POST /private-sessions/requests          a family asks (row 4.36): its own athletes, a coach
 *                                            from the offer list, 1–3 preferred start times
 *   PUT  /private-sessions/bookings/:id/propose  staff pick one preferred time (facilities.book;
 *                                            availability + clash checks; priced, no order yet)
 *   PUT  /private-sessions/bookings/:id/accept   the requester (or the payer) accepts the time:
 *                                            re-checked, booked, and only then the orders placed
 *
 * Money is commerce's: a priced booking asks commerce to place one order per athlete for the
 * athlete's paying guardian (people's billing record), through `placeExternalOrder` with the
 * ref `private:<booking>:<athlete>` — idempotent, so a retried create resumes. Cancelling asks
 * commerce to cancel those orders (an unpaid invoice is voided; a paid one stays for a refund).
 * Nothing here charges. Staff with `facilities.book` see the payment column; a coach sees only
 * his own availability and bookings, never payment. A family (guardian or adult athlete, from
 * person links) sees the coaches who offer private sessions and the bookings of its own athletes
 * only — other families' children in a small group are left out — with the invoices it pays. Every booking, cancel and no-show publishes
 * `private-booking-changed` v1 for commerce / finance.
 */

type Caller = ReturnType<typeof tenantCaller>;
type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const MINUTE = 60_000;
const DAY = 86_400_000;

// --- wire --------------------------------------------------------------------------------------

interface MoneyWire {
  amountMinor: number;
  currency: string;
}

export interface PrivateCoachViewWire {
  staffId: string;
  name: string;
  sports: string[];
  availability: { weekday: number; from: string; to: string; branchName: string }[];
  hourlyRate: MoneyWire;
  bookedMinutesThisWeek: number;
  /** Safety's vetting gate: required credentials valid + verified today (bookable). */
  cleared: boolean;
}

export interface PrivateBookingViewWire {
  id: string;
  coach: { staffId: string; name: string };
  athletes: { id: string; name: string }[];
  kind: "one_to_one" | "small_group";
  startsAt: string;
  endsAt: string;
  venue: string;
  status: "requested" | "proposed" | "booked" | "completed" | "cancelled" | "no_show";
  price: MoneyWire | null;
  /**
   * For a proposal: what the caller's family pays (the caller's share of `price`, the same rule the
   * orders use at accept, on the same basis as `price`: VAT is applied by the display rule and the
   * order, not here). `null` when the session is free, the caller pays for none of
   * its athletes, or the booking is not a proposal.
   */
  ownPrice: MoneyWire | null;
  /** A family request's preferred start times (ISO, earliest first); [] for a staff booking. */
  preferredSlots: string[];
  payment: {
    status: "free" | "unpaid" | "overdue" | "paid" | "void";
    invoices: {
      orderId: string;
      invoiceId: string | null;
      invoiceNumber: string | null;
      status: string;
      payerName: string;
      amount: MoneyWire;
    }[];
  } | null;
  note: string | null;
  cancelReason: string | null;
  /** The payer cancelled after the academy's cutoff: the order stands in commerce. */
  lateCancel: boolean;
  /**
   * The coach's clearance lapsed after this upcoming booking was made (row 2.56): staff and the
   * coach see it so a cover coach is found; false for families and past or closed bookings.
   */
  coachNotCleared: boolean;
  can: { cancel: boolean; markNoShow: boolean; propose: boolean; accept: boolean };
  /**
   * For the paying guardian while he may cancel: free until `freeUntil`; after it the cancel is
   * late and `fee` (his own orders, null when free) stays to pay. Null for staff and others.
   */
  cancelQuote: { freeUntil: string; late: boolean; fee: MoneyWire | null } | null;
}

export interface PrivateSessionsBoardWire {
  coaches: PrivateCoachViewWire[];
  bookings: PrivateBookingViewWire[];
  can: { book: boolean; seePayments: boolean; request: boolean };
  /** The academy calendar's IANA zone: availability windows are read in it. */
  timeZone: string;
  /** A family viewer's own athletes (his children, or himself as an adult athlete); else []. */
  athletes: { id: string; name: string }[];
}

// --- coaches (from the team read model) ---------------------------------------------------------

interface CoachRef {
  staffId: string;
  userId: string | null;
  name: string;
  sports: string[];
  /** Home branch: the branch of his first team as head coach, else of his first team. */
  branchScopeId: string | null;
  branchPath: string;
  branchName: string;
}

function coachesOf(teams: readonly Team[]): Map<string, CoachRef> {
  const out = new Map<string, CoachRef>();
  const ordered = [...teams]
    .filter((t) => t.status !== "archived")
    .sort((x, y) => x.name.localeCompare(y.name));
  for (const head of [true, false])
    for (const t of ordered)
      for (const c of t.coaches ?? []) {
        if (head !== (c.role === "head_coach")) continue;
        const prev = out.get(c.staffId);
        if (prev) {
          if (!prev.sports.includes(t.sportKey)) prev.sports.push(t.sportKey);
          continue;
        }
        out.set(c.staffId, {
          staffId: c.staffId,
          userId: c.userId,
          name: c.name,
          sports: [t.sportKey],
          branchScopeId: t.branchScopeId ?? null,
          branchPath: t.scopePath.split(".").slice(0, -1).join(".") || t.scopePath,
          branchName: t.branchName,
        });
      }
  return out;
}

/** Safety's vetting gate (row 2.56), called from this file so Encore attributes it to scheduling. */
const clearance: ClearanceCall = (req) => safety.staffClearance(req);

const allTeams = (em: EntityManager) => em.find(TeamRow, {}, { filters: { scope: false } });

// --- who --------------------------------------------------------------------------------------

/** Staff who book (and see payment) vs a coach who only sees his own. */
const books = (a: Caller) => can(a, "facilities.book", null);

async function viewer(em: EntityManager, a: Caller) {
  const staff = books(a);
  if (staff) return { staff, own: new Set<string>(), family: null };
  const links = await callerLinks(em, a);
  const kids = [...links.childIds, ...(links.athleteId ? [links.athleteId] : [])];
  if (!links.staffIds.length && !kids.length)
    throw coded.permissionDenied(
      "scheduling_private_sessions_are_for_staff_coaches",
      "Private sessions are for staff, coaches and families",
    );
  // A coach who is also a parent is served as the coach (his board); families otherwise.
  return {
    staff,
    own: new Set(links.staffIds),
    family: links.staffIds.length ? null : new Set(kids),
  };
}

// --- views ------------------------------------------------------------------------------------

const PAY_RANK = { overdue: 4, unpaid: 3, paid: 2, void: 1, free: 0 } as const;
type PayStatus = keyof typeof PAY_RANK;
const payStatus = (s: string): PayStatus =>
  s === "paid" ? "paid" : s === "overdue" ? "overdue" : s === "void" ? "void" : "unpaid";

const isPending = (b: PrivateBooking) => b.status === "requested" || b.status === "proposed";

function statusOf(b: PrivateBooking, now: Date): PrivateBookingViewWire["status"] {
  if (b.status === "cancelled") return "cancelled";
  if (b.status === "no_show") return "no_show";
  if (b.status === "requested" || b.status === "proposed") return b.status;
  return b.endsAt <= now ? "completed" : "booked";
}

async function athleteNames(ids: readonly string[]) {
  if (!ids.length) return new Map<string, { name: string; status: string; payer: string | null }>();
  const { athletes } = await people.billingNames({ athleteIds: [...new Set(ids)], userIds: [] });
  return new Map(
    athletes.map((x) => [
      x.id,
      // The payer from registration, else the primary guardian.
      { name: x.name, status: x.status, payer: x.payerUserId ?? x.primaryGuardianUserId },
    ]),
  );
}

async function bookingViews(
  a: Caller,
  rows: readonly PrivateBooking[],
  coaches: ReadonlyMap<string, CoachRef>,
  staff: boolean,
  own: ReadonlySet<string> = new Set(),
  /** A family viewer's own athletes: only they are listed, and only the orders the caller pays. */
  family: ReadonlySet<string> | null = null,
  /** The academy's `privateSessions.cancelHoursBefore`, for a payer's cancel quote. */
  hoursBefore: number = PRIVATE_SESSION_CANCEL_HOURS_DEFAULT,
  /** Staff safety won't clear today (the board asks; single-booking replies pass none). */
  blocked: ReadonlySet<string> = new Set(),
): Promise<PrivateBookingViewWire[]> {
  const names = await athleteNames(rows.flatMap((b) => b.athleteIds));
  const mine = (o: PrivateOrderJson) => o.payerUserId === a.userID;
  const refs = rows.flatMap((b) =>
    b.orders.filter((o) => staff || (family !== null && mine(o))).map((o) => o.externalRef),
  );
  const orders = refs.length
    ? new Map(
        (await commerce.externalOrders({ externalRefs: refs })).orders.map((o) => [
          o.externalRef,
          o,
        ]),
      )
    : new Map<string, never>();
  const now = new Date();
  const staffOn = (b: PrivateBooking) => staff && can(a, "facilities.book", b.scopePath);
  // The paying guardian may cancel his own (§13.4); the window decides whether it is late.
  const isPayer = (b: PrivateBooking) =>
    b.orders.some((o) => o.payerUserId === a.userID) ||
    b.athleteIds.some((x) => names.get(x)?.payer === a.userID);
  // A request is the requester's (or the payer's) to accept or withdraw.
  const isRequester = (b: PrivateBooking) => b.createdBy === a.userID || isPayer(b);
  return rows.map((b) => {
    const st = statusOf(b, now);
    const quote: MoneyWire | null =
      b.priceMinor !== null && b.priceMinor !== undefined && b.currency
        ? { amountMinor: b.priceMinor, currency: b.currency }
        : null;
    const pending = st === "requested" || st === "proposed";
    const invoices = b.orders.flatMap((o) => {
      if (!staff && !mine(o)) return [];
      const x = orders.get(o.externalRef);
      return x
        ? [
            {
              orderId: x.orderId,
              invoiceId: x.invoiceId,
              invoiceNumber: x.invoiceNumber,
              status: x.invoiceStatus,
              payerName: x.payerName,
              amount: x.amount,
            },
          ]
        : [];
    });
    const canCancel = pending
      ? staffOn(b) || isRequester(b)
      : st === "booked" && (staffOn(b) || (isPayer(b) && b.startsAt.getTime() > now.getTime()));
    const payerCancel = canCancel && !pending && !staffOn(b);
    const feeMinor = b.orders.filter(mine).reduce((n, o) => n + o.amountMinor, 0);
    const pay: PayStatus = invoices.length
      ? invoices.map((i) => payStatus(i.status)).sort((p, q) => PAY_RANK[q] - PAY_RANK[p])[0]!
      : "free";
    return {
      id: b.id,
      coach: { staffId: b.staffId, name: coaches.get(b.staffId)?.name ?? "Coach" },
      athletes: b.athleteIds
        .filter((id) => family === null || family.has(id))
        .map((id) => ({ id, name: names.get(id)?.name ?? "Unknown" })),
      kind: b.athleteIds.length > 1 ? "small_group" : "one_to_one",
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      venue: b.venue,
      status: st,
      price: quote,
      ownPrice:
        st === "proposed"
          ? ownShare({
              price: quote,
              athletes: b.athleteIds.map((id) => ({
                id,
                payerUserId: names.get(id)?.payer ?? null,
              })),
              callerUserId: a.userID,
            })
          : null,
      payment:
        !pending && (staff || (family !== null && invoices.length))
          ? { status: pay, invoices }
          : null,
      preferredSlots: [...(b.preferredSlots ?? [])],
      note: b.note ?? null,
      cancelReason: b.cancelReason ?? null,
      lateCancel: b.lateCancel ?? false,
      coachNotCleared:
        (staff || own.has(b.staffId)) &&
        (st === "booked" || pending) &&
        b.startsAt.getTime() > now.getTime() &&
        blocked.has(b.staffId),
      can: {
        cancel: canCancel,
        markNoShow:
          st !== "cancelled" &&
          st !== "no_show" &&
          b.startsAt.getTime() <= now.getTime() &&
          !pending &&
          (staffOn(b) || own.has(b.staffId)),
        propose: pending && staffOn(b),
        accept: st === "proposed" && isRequester(b) && b.startsAt.getTime() > now.getTime(),
      },
      cancelQuote: payerCancel
        ? {
            freeUntil: new Date(
              b.startsAt.getTime() - Math.max(0, hoursBefore) * 3_600_000,
            ).toISOString(),
            late: privateCancelWindow(b.startsAt, now, hoursBefore) === "late",
            fee:
              feeMinor > 0 && b.currency ? { amountMinor: feeMinor, currency: b.currency } : null,
          }
        : null,
    };
  });
}

function coachView(
  c: CoachRef,
  profile: PrivateCoach | undefined,
  bookings: readonly PrivateBooking[],
  currency: string,
  cleared: boolean,
): PrivateCoachViewWire {
  const now = Date.now();
  const weekEnd = now + 7 * DAY;
  return {
    staffId: c.staffId,
    name: c.name,
    sports: [...c.sports].sort(),
    availability: (profile?.availability ?? []).map((w) => ({ ...w, branchName: c.branchName })),
    hourlyRate: {
      amountMinor: profile?.hourlyRateMinor ?? 0,
      currency: profile?.currency ?? currency,
    },
    bookedMinutesThisWeek: bookings
      .filter(
        (b) =>
          b.staffId === c.staffId &&
          b.status === "booked" &&
          b.startsAt.getTime() >= now &&
          b.startsAt.getTime() < weekEnd,
      )
      .reduce((n, b) => n + (b.endsAt.getTime() - b.startsAt.getTime()) / MINUTE, 0),
    cleared,
  };
}

async function reportingCurrency(): Promise<string> {
  return (await tenancy.context()).tenant.reportingCurrency;
}

/** The academy's private-session policy (spec 049 `privateSessions.*`, defaults where unset). */
async function policy(tenantId: string) {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "privateSessions." });
  const v = (key: string) => entries.find((e) => e.key === key)?.value;
  const hours = v("privateSessions.cancelHoursBefore");
  return {
    cancelHoursBefore:
      typeof hours === "number" && hours >= 0 ? hours : PRIVATE_SESSION_CANCEL_HOURS_DEFAULT,
    noShowFee: v("privateSessions.noShowFee") === "none" ? ("none" as const) : ("full" as const),
  };
}

/** Live: the private-sessions board refreshes (ids only). */
function livePrivate(a: Caller, b: { id: string; scopePath: string }, op: "create" | "update") {
  return announce(
    recordChanged.publish(recordChange(a.tenantID, b.scopePath, "private_booking", b.id, op)),
  );
}

async function publishPrivate(
  a: Caller,
  b: PrivateBooking,
  kind: PrivateBookingChangedV1["kind"],
  ordersKept: boolean,
): Promise<void> {
  await livePrivate(a, b, kind === "booked" || kind === "requested" ? "create" : "update");
  await privateBookingChanged.publish({
    version: 1,
    // A proposal can be made again for another time: that is a new notice.
    dedupeKey:
      kind === "proposed"
        ? `private-booking.${kind}:${b.id}:${b.startsAt.getTime()}`
        : `private-booking.${kind}:${b.id}`,
    tenantId: a.tenantID,
    bookingId: b.id,
    scopePath: b.scopePath,
    staffId: b.staffId,
    athleteIds: [...b.athleteIds],
    kind,
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    lateCancel: b.lateCancel ?? false,
    ordersKept,
    orderRefs: b.orders.map((o) => o.externalRef),
    actorUserId: a.userID,
    occurredAt: new Date().toISOString(),
  });
}

// --- shared booking checks + orders -------------------------------------------------------------

/**
 * Inside `withTenant`: [startsAt, +minutes) is inside the coach's availability and clear of his
 * other bookings, his scheduled sessions and his busy blocks, and of the athletes' other
 * bookings. Takes the coach's advisory lock, so the check and the write that follows are atomic.
 * Returns his profile (the rate).
 */
async function checkSlot(
  em: EntityManager,
  a: Caller,
  coach: CoachRef,
  ids: readonly string[],
  startsAt: Date,
  minutes: number,
): Promise<PrivateCoach> {
  const profile = await em.findOne(PrivateCoachRow, { staffId: coach.staffId });
  if (!profile?.availability.length)
    throw coded.failedPrecondition(
      "scheduling_does_not_take_private_sessions",
      `${coach.name} doesn't take private sessions`,
    );
  const { timeZone } = await loadCalendar(a.tenantID);
  if (!withinAvailability(profile.availability, startsAt.toISOString(), minutes, timeZone))
    throw coded.failedPrecondition(
      "scheduling_is_not_available_then",
      `${coach.name} isn't available then`,
    );
  // One booking at a time per coach (the clash check and the write are atomic).
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `private-session|${coach.staffId}`,
  ]);
  const endsAt = new Date(startsAt.getTime() + minutes * MINUTE);
  const overlap = { startsAt: { $lt: endsAt }, endsAt: { $gt: startsAt } };
  const clash = await em.find(
    PrivateBookingRow,
    { status: "booked", ...overlap },
    { filters: { scope: false } },
  );
  if (clash.some((b) => b.staffId === coach.staffId || b.athleteIds.some((x) => ids.includes(x))))
    throw coded.failedPrecondition(
      "scheduling_that_time_clashes_with_another_private",
      "That time clashes with another private session",
    );
  const sessions = await em.find(
    EventRow,
    { status: "scheduled", ...overlap },
    { filters: { scope: false } },
  );
  if (sessions.some((e) => e.coachStaffIds.includes(coach.staffId)))
    throw coded.failedPrecondition(
      "scheduling_is_coaching_session_then",
      `${coach.name} is coaching a session then`,
    );
  const busy = await em.count(BusyRow, { staffId: coach.staffId, ...overlap });
  if (busy > 0)
    throw coded.failedPrecondition(
      "scheduling_is_away_or_busy_then",
      `${coach.name} is away or busy then`,
    );
  return profile;
}

/** The price from the coach's rate; null when he charges nothing. */
const priceOf = (profile: PrivateCoach, minutes: number, ids: readonly string[]) =>
  profile.hourlyRateMinor === 0
    ? null
    : privateSessionPrice(
        { amountMinor: profile.hourlyRateMinor, currency: profile.currency },
        minutes,
        ids.length,
      );

/**
 * After the booking commits: one commerce order per athlete for his paying guardian (the price
 * split evenly). Idempotent per ref, so a retry resumes here. Never charges.
 */
async function placeOrders(
  a: Caller,
  b: PrivateBooking,
  coachName: string,
  names: Awaited<ReturnType<typeof athleteNames>>,
): Promise<void> {
  if (!b.priceMinor || !b.currency) return;
  const share = privateSessionShare(
    { amountMinor: b.priceMinor, currency: b.currency },
    b.athleteIds.length,
  ).amountMinor;
  const placed: PrivateOrderJson[] = [];
  for (const athleteId of b.athleteIds) {
    const payer = names.get(athleteId)?.payer;
    if (!payer) continue; // no paying guardian on file — staff invoice by hand
    const ref = `private:${b.id}:${athleteId}`;
    await commerce.placeExternalOrder({
      externalRef: ref,
      payerUserId: payer,
      scopeId: b.scopeId,
      lines: [
        {
          description: `Private session with ${coachName} · ${b.startsAt.toISOString().slice(0, 10)}`,
          unitMinor: share,
          athleteId,
        },
      ],
      note: `Private session ${b.id}`,
    });
    placed.push({ externalRef: ref, athleteId, payerUserId: payer, amountMinor: share });
  }
  const orm = await getOrm();
  await withTenant(orm, a, async (em) => {
    const row = await em.findOneOrFail(
      PrivateBookingRow,
      { id: b.id },
      { filters: { scope: false } },
    );
    row.orders = placed;
    row.updatedAt = new Date();
    await em.flush();
    b.orders = placed;
  });
}

// --- the board ----------------------------------------------------------------------------------

/** `GET /private-sessions` — coaches with availability and every booking (a coach: his own). */
export const privateSessions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/private-sessions" },
  async (): Promise<PrivateSessionsBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      const orm = await getOrm();
      const got = await withTenant(orm, a, async (em) => {
        const v = await viewer(em, a);
        const coaches = coachesOf(await allTeams(em));
        const profiles = await em.find(PrivateCoachRow, {});
        const { timeZone } = await loadCalendar(a.tenantID);
        return { v, coaches, profiles, timeZone };
      });
      const { v, coaches, profiles, timeZone } = got;
      const rows = v.staff
        ? await withScope(orm, a, (em) =>
            em.find(PrivateBookingRow, {}, { orderBy: { startsAt: "desc" }, limit: 500 }),
          )
        : await withTenant(orm, a, (em) =>
            em.find(
              PrivateBookingRow,
              v.family
                ? { athleteIds: { $overlap: [...v.family] } }
                : { staffId: { $in: [...v.own] } },
              { orderBy: { startsAt: "desc" }, limit: 500, filters: { scope: false } },
            ),
          );
      const currency = await reportingCurrency();
      const byStaff = new Map(profiles.map((p) => [p.staffId as string, p]));
      // A family sees the academy's offer list: coaches with at least one availability window.
      const offers = (staffId: string) => (byStaff.get(staffId)?.availability.length ?? 0) > 0;
      const visibleCoaches = [...coaches.values()]
        .filter((c) => v.staff || v.own.has(c.staffId) || (v.family !== null && offers(c.staffId)))
        .sort((x, y) => x.name.localeCompare(y.name));
      // Also the coaches of upcoming bookings: a clearance can lapse after the booking was made.
      const now = Date.now();
      const blocked = new Set(
        (
          await blockedStaff(
            [
              ...visibleCoaches.map((c) => c.staffId),
              ...rows.filter((b) => b.startsAt.getTime() > now).map((b) => b.staffId),
            ],
            clearance,
          )
        ).map((b) => b.staffId),
      );
      return {
        coaches: visibleCoaches.map((c) =>
          coachView(c, byStaff.get(c.staffId), rows, currency, !blocked.has(c.staffId)),
        ),
        bookings: await bookingViews(
          a,
          rows,
          coaches,
          v.staff,
          v.own,
          v.family,
          (await policy(a.tenantID)).cancelHoursBefore,
          blocked,
        ),
        can: { book: v.staff, seePayments: v.staff, request: v.family !== null },
        timeZone,
        athletes: v.family
          ? [...(await athleteNames([...v.family])).entries()]
              .filter(([, x]) => x.status === "active")
              .map(([id, x]) => ({ id, name: x.name }))
              .sort((x, y) => x.name.localeCompare(y.name))
          : [],
      };
    }),
);

// --- book ---------------------------------------------------------------------------------------

interface CreateBookingRequest extends Idem {
  staffId: string;
  athleteIds: string[];
  startsAt: string;
  durationMinutes: number;
  venue?: string | null;
  note?: string | null;
  /** Default: priced from the coach's rate. `false` books a free session. */
  charge?: boolean;
}

/**
 * `POST /private-sessions/bookings` — 1–4 athletes with a coach, inside his availability and
 * clear of his other commitments. A priced booking places one commerce order per athlete for
 * the athlete's paying guardian (the price split evenly); never charges.
 */
export const createPrivateBooking = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/private-sessions/bookings" },
  async (req: CreateBookingRequest): Promise<PrivateBookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      // Staff only: a family (it reads the board since row 4.36) is refused before its input is
      // validated (api-e2e, ACA-482); the coach's branch is checked below.
      if (!a.grantedPaths.some((p) => can(a, "facilities.book", p)))
        throw coded.permissionDenied(
          "scheduling_missing_permission_facilities_book",
          "missing permission facilities.book",
        );
      fromPublicId("staff", req.staffId);
      const ids = [...new Set(req.athleteIds)];
      if (ids.length < 1 || ids.length > PRIVATE_SESSION_MAX_ATHLETES)
        throw coded.invalidArgument(
          "scheduling_book_1_to_athletes",
          `Book 1 to ${PRIVATE_SESSION_MAX_ATHLETES} athletes`,
        );
      for (const id of ids) fromPublicId("athlete", id);
      if (!PRIVATE_SESSION_DURATIONS.includes(req.durationMinutes))
        throw coded.invalidArgument(
          "scheduling_30_45_60_or_90_minutes",
          "30, 45, 60 or 90 minutes",
        );
      const start = Date.parse(req.startsAt);
      if (Number.isNaN(start) || start <= Date.now())
        throw coded.invalidArgument("scheduling_pick_time_in_future", "Pick a time in the future");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createPrivateBooking",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const names = await athleteNames(ids);
          for (const id of ids)
            if (names.get(id)?.status !== "active")
              throw coded.invalidArgument(
                "scheduling_only_active_athletes_can_be_booked",
                "Only active athletes can be booked",
              );
          const startsAt = new Date(start);
          const endsAt = new Date(start + req.durationMinutes * MINUTE);
          const made = await withTenant(orm, a, async (em) => {
            const resumed = await em.findOne(
              PrivateBookingRow,
              { idempotencyKey: req.idempotencyKey },
              { filters: { scope: false } },
            );
            const coaches = coachesOf(await allTeams(em));
            const coach = coaches.get(req.staffId);
            if (!coach) throw coded.notFound("scheduling_coach_not_found", "coach not found");
            if (resumed) return { booking: resumed, coach, coaches, rate: null };
            requirePermission(a, "facilities.book", coach.branchPath);
            await requireStaffCleared([req.staffId], clearance, (b) =>
              recordAudit(a, a.tenantID, blockedAudit(coach.branchPath, "private_session", b)),
            );
            // ACA-1372: a private session is run by its one coach, who must be an adult in charge.
            await requireAdultInCharge([req.staffId], clearance, (refused) =>
              recordAudit(
                a,
                a.tenantID,
                noAdultAudit(coach.branchPath, "private_session", refused),
              ),
            );
            if (!coach.branchScopeId)
              throw coded.failedPrecondition(
                "scheduling_coach_s_team_is_not",
                "The coach's team isn't under a branch",
              );
            const profile = await checkSlot(em, a, coach, ids, startsAt, req.durationMinutes);
            const price = req.charge === false ? null : priceOf(profile, req.durationMinutes, ids);
            const now = new Date();
            const b = em.create(PrivateBookingRow, {
              id: newPublicId("privateBooking"),
              tenantId: a.tenantID,
              scopeId: coach.branchScopeId,
              scopePath: coach.branchPath,
              staffId: req.staffId,
              athleteIds: ids,
              startsAt,
              endsAt,
              venue: req.venue?.trim() || coach.branchName || "Main venue",
              status: "booked",
              priceMinor: price?.amountMinor ?? null,
              currency: price?.currency ?? null,
              orders: [],
              note: req.note?.trim() || null,
              cancelReason: null,
              idempotencyKey: req.idempotencyKey,
              createdBy: a.userID,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return { booking: b, coach, coaches, rate: price };
          });
          const b = made.booking;
          await placeOrders(a, b, made.coach.name, names);
          await recordAudit(a, a.tenantID, {
            action: "session.created",
            scopePath: b.scopePath,
            target: {
              type: "session",
              id: b.id,
              label: `Private session · ${made.coach.name} · ${b.athleteIds.map((x) => names.get(x)?.name ?? "Unknown").join(", ")}`,
            },
            changes: [
              { field: "startsAt", after: b.startsAt.toISOString(), class: "public" },
              { field: "athletes", after: b.athleteIds.length, class: "public" },
              { field: "priceMinor", after: b.priceMinor ?? null, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
            dedupeKey: `private-session.created:${b.id}`,
          });
          await publishPrivate(a, b, "booked", true);
          const [view] = await bookingViews(a, [b], made.coaches, true);
          return view!;
        },
      );
    }),
);

// --- cancel -------------------------------------------------------------------------------------

/**
 * `PUT /private-sessions/bookings/:id/cancel` — a reason is required.
 *
 *   staff (`facilities.book` on the branch)  until it ends; unpaid orders are cancelled in
 *                                            commerce (invoice voided), a paid one stays for a
 *                                            refund there
 *   the paying guardian                      before it starts; up to the academy's
 *                                            `privateSessions.cancelHoursBefore` the orders are
 *                                            cancelled as above, later it is a late cancel: the
 *                                            reason is recorded and commerce keeps the order
 *
 * Anyone else gets `not_found` (no existence leak).
 */
export const cancelPrivateBooking = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/private-sessions/bookings/:id/cancel",
  },
  async (req: Idem & { id: string; reason: string }): Promise<PrivateBookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("privateBooking", req.id);
      const reason = req.reason.trim();
      if (!reason) throw coded.invalidArgument("scheduling_give_reason", "Give a reason");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelPrivateBooking",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const found = await withTenant(orm, a, (em) =>
            em.findOne(PrivateBookingRow, { id: req.id }, { filters: { scope: false } }),
          );
          if (!found) throw coded.notFound("scheduling_booking_not_found", "booking not found");
          const staff = can(a, "facilities.book", found.scopePath);
          if (!staff) {
            const names = await athleteNames(found.athleteIds);
            const payer =
              found.orders.some((o) => o.payerUserId === a.userID) ||
              found.athleteIds.some((x) => names.get(x)?.payer === a.userID) ||
              // A request (not yet booked) is also its requester's to withdraw.
              (isPending(found) && found.createdBy === a.userID);
            if (!payer) throw coded.notFound("scheduling_booking_not_found", "booking not found");
          }
          const hoursBefore = staff ? 0 : (await policy(a.tenantID)).cancelHoursBefore;
          const out = await withTenant(orm, a, async (em) => {
            const b = await em.findOneOrFail(
              PrivateBookingRow,
              { id: req.id },
              { filters: { scope: false } },
            );
            const coaches = coachesOf(await allTeams(em));
            if (b.status === "cancelled") return { b, coaches, changed: false, was: "cancelled" };
            const now = new Date();
            const was = statusOf(b, now);
            const pending = isPending(b);
            if (!pending && was !== "booked")
              throw coded.failedPrecondition(
                "scheduling_session_that_has_happened_can",
                "A session that has happened can't be cancelled",
              );
            // A request or proposal has no orders: withdrawing it is always free.
            const window =
              staff || pending ? "free" : privateCancelWindow(b.startsAt, now, hoursBefore);
            if (window === "started")
              throw coded.failedPrecondition(
                "scheduling_session_that_has_started_can",
                "A session that has started can't be cancelled",
              );
            b.status = "cancelled";
            b.cancelReason = reason;
            b.lateCancel = window === "late";
            b.updatedAt = now;
            await em.flush();
            return { b, coaches, changed: true, was };
          });
          if (out.changed) {
            if (!out.b.lateCancel)
              for (const o of out.b.orders)
                await commerce.cancelExternalOrder({
                  externalRef: o.externalRef,
                  reason: `Private session ${out.b.id} cancelled`,
                });
            await recordAudit(a, a.tenantID, {
              action: "session.cancelled",
              scopePath: out.b.scopePath,
              target: {
                type: "session",
                id: out.b.id,
                label: `Private session · ${out.b.startsAt.toISOString().slice(0, 10)}`,
              },
              changes: [
                { field: "status", before: out.was, after: "cancelled", class: "public" },
                { field: "lateCancel", after: out.b.lateCancel, class: "public" },
              ],
              reason,
              idempotencyKey: req.idempotencyKey,
              dedupeKey: `private-session.cancelled:${out.b.id}`,
            });
            // Commerce / finance only hear about bookings (a request never placed an order).
            if (out.was === "booked") await publishPrivate(a, out.b, "cancelled", out.b.lateCancel);
            else await livePrivate(a, out.b, "update");
          }
          const [view] = await bookingViews(a, [out.b], out.coaches, staff);
          return view!;
        },
      );
    }),
);

// --- family requests (row 4.36) -----------------------------------------------------------------

const MAX_PREFERRED_SLOTS = 3;
const NOTE_MAX = 500;

interface RequestSessionRequest extends Idem {
  staffId: string;
  athleteIds: string[];
  /** 1–3 preferred start times (ISO, in the future). */
  preferredSlots: string[];
  durationMinutes: number;
  note?: string | null;
}

/**
 * `POST /private-sessions/requests` — a guardian (for his linked children) or an adult athlete
 * (for himself) asks a coach from the academy's offer list for a session at one of 1–3 preferred
 * times. Nothing is booked or priced yet: staff propose a time, the family accepts it. Asking for
 * someone else's child is `permission_denied`.
 */
export const requestPrivateSession = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/private-sessions/requests" },
  async (req: RequestSessionRequest): Promise<PrivateBookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("staff", req.staffId);
      const ids = [...new Set(req.athleteIds)];
      if (ids.length < 1 || ids.length > PRIVATE_SESSION_MAX_ATHLETES)
        throw coded.invalidArgument(
          "scheduling_request_for_1_to_athletes",
          `Request for 1 to ${PRIVATE_SESSION_MAX_ATHLETES} athletes`,
        );
      for (const id of ids) fromPublicId("athlete", id);
      if (!PRIVATE_SESSION_DURATIONS.includes(req.durationMinutes))
        throw coded.invalidArgument(
          "scheduling_30_45_60_or_90_minutes",
          "30, 45, 60 or 90 minutes",
        );
      const starts = [...new Set(req.preferredSlots.map((x) => Date.parse(x)))].sort(
        (x, y) => x - y,
      );
      if (starts.length < 1 || starts.length > MAX_PREFERRED_SLOTS)
        throw coded.invalidArgument(
          "scheduling_pick_1_to_preferred_times",
          `Pick 1 to ${MAX_PREFERRED_SLOTS} preferred times`,
        );
      if (starts.some((x) => Number.isNaN(x) || x <= Date.now()))
        throw coded.invalidArgument("scheduling_pick_times_in_future", "Pick times in the future");
      const note = req.note?.trim() || null;
      if (note && note.length > NOTE_MAX)
        throw coded.invalidArgument(
          "scheduling_keep_note_under_characters",
          `Keep the note under ${NOTE_MAX} characters`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "requestPrivateSession",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const names = await athleteNames(ids);
          for (const id of ids)
            if (names.get(id)?.status !== "active")
              throw coded.invalidArgument(
                "scheduling_only_active_athletes_can_have",
                "Only active athletes can have a private session",
              );
          const made = await withTenant(orm, a, async (em) => {
            const links = await callerLinks(em, a);
            const mine = new Set([
              ...links.childIds,
              ...(links.athleteId ? [links.athleteId] : []),
            ]);
            if (!ids.every((id) => mine.has(id)))
              throw coded.permissionDenied(
                "scheduling_request_sessions_for_your_own_athletes",
                "Request sessions for your own athletes only",
              );
            const coaches = coachesOf(await allTeams(em));
            const coach = coaches.get(req.staffId);
            if (!coach) throw coded.notFound("scheduling_coach_not_found", "coach not found");
            const resumed = await em.findOne(
              PrivateBookingRow,
              { idempotencyKey: req.idempotencyKey },
              { filters: { scope: false } },
            );
            if (resumed) return { b: resumed, coach, coaches, created: false };
            const profile = await em.findOne(PrivateCoachRow, { staffId: req.staffId });
            if (!profile?.availability.length)
              throw coded.failedPrecondition(
                "scheduling_does_not_take_private_sessions",
                `${coach.name} doesn't take private sessions`,
              );
            if (!coach.branchScopeId)
              throw coded.failedPrecondition(
                "scheduling_coach_s_team_is_not",
                "The coach's team isn't under a branch",
              );
            const now = new Date();
            const b = em.create(PrivateBookingRow, {
              id: newPublicId("privateBooking"),
              tenantId: a.tenantID,
              scopeId: coach.branchScopeId,
              scopePath: coach.branchPath,
              staffId: req.staffId,
              athleteIds: ids,
              // The earliest preferred time until staff propose one.
              startsAt: new Date(starts[0]!),
              endsAt: new Date(starts[0]! + req.durationMinutes * MINUTE),
              venue: coach.branchName || "Main venue",
              status: "requested",
              priceMinor: null,
              currency: null,
              orders: [],
              preferredSlots: starts.map((x) => new Date(x).toISOString()),
              note,
              cancelReason: null,
              idempotencyKey: req.idempotencyKey,
              createdBy: a.userID,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return { b, coach, coaches, created: true };
          });
          if (made.created)
            await recordAudit(a, a.tenantID, {
              action: "session.requested",
              scopePath: made.b.scopePath,
              target: {
                type: "session",
                id: made.b.id,
                label: `Private session request · ${made.coach.name}`,
              },
              changes: [
                { field: "preferredSlots", after: made.b.preferredSlots.length, class: "public" },
                { field: "athletes", after: made.b.athleteIds.length, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
              dedupeKey: `private-session.requested:${made.b.id}`,
            });
          if (made.created) await publishPrivate(a, made.b, "requested", false);
          const [view] = await bookingViews(
            a,
            [made.b],
            made.coaches,
            false,
            new Set(),
            new Set(ids),
          );
          return view!;
        },
      );
    }),
);

/**
 * `PUT /private-sessions/bookings/:id/propose` — staff (`facilities.book` on the branch) pick a
 * time for a request, one of the family's preferred times: it must be in the coach's
 * availability and clear of his commitments, and is priced from his rate. No order yet — the
 * family accepts it first. A proposal can be re-proposed.
 */
export const proposePrivateSession = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/private-sessions/bookings/:id/propose",
  },
  async (req: Idem & { id: string; startsAt: string }): Promise<PrivateBookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("privateBooking", req.id);
      const start = Date.parse(req.startsAt);
      if (Number.isNaN(start) || start <= Date.now())
        throw coded.invalidArgument("scheduling_pick_time_in_future", "Pick a time in the future");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "proposePrivateSession",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const b = await em.findOne(
              PrivateBookingRow,
              { id: req.id },
              { filters: { scope: false } },
            );
            if (!b || !can(a, "facilities.book", b.scopePath))
              throw coded.notFound("scheduling_booking_not_found", "booking not found");
            if (!isPending(b))
              throw coded.failedPrecondition(
                "scheduling_only_request_can_have",
                "Only a request can have a time proposed",
              );
            const startsAt = new Date(start);
            if (!b.preferredSlots.some((x) => Date.parse(x) === start))
              throw coded.invalidArgument(
                "scheduling_propose_one_of_family_s",
                "Propose one of the family's preferred times",
              );
            const coaches = coachesOf(await allTeams(em));
            const coach = coaches.get(b.staffId);
            if (!coach) throw coded.notFound("scheduling_coach_not_found", "coach not found");
            await requireStaffCleared([b.staffId], clearance, (x) =>
              recordAudit(a, a.tenantID, blockedAudit(coach.branchPath, "private_session", x)),
            );
            // ACA-1372: a private session is run by its one coach, who must be an adult in charge.
            await requireAdultInCharge([b.staffId], clearance, (refused) =>
              recordAudit(
                a,
                a.tenantID,
                noAdultAudit(coach.branchPath, "private_session", refused),
              ),
            );
            const minutes = (b.endsAt.getTime() - b.startsAt.getTime()) / MINUTE;
            const profile = await checkSlot(em, a, coach, b.athleteIds, startsAt, minutes);
            const price = priceOf(profile, minutes, b.athleteIds);
            b.startsAt = startsAt;
            b.endsAt = new Date(start + minutes * MINUTE);
            b.status = "proposed";
            b.priceMinor = price?.amountMinor ?? null;
            b.currency = price?.currency ?? null;
            b.updatedAt = new Date();
            await em.flush();
            return { b, coaches, coach };
          });
          await recordAudit(a, a.tenantID, {
            action: "session.proposed",
            scopePath: out.b.scopePath,
            target: {
              type: "session",
              id: out.b.id,
              label: `Private session request · ${out.coach.name}`,
            },
            changes: [
              { field: "startsAt", after: out.b.startsAt.toISOString(), class: "public" },
              { field: "priceMinor", after: out.b.priceMinor ?? null, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await publishPrivate(a, out.b, "proposed", false);
          const [view] = await bookingViews(a, [out.b], out.coaches, true);
          return view!;
        },
      );
    }),
);

/**
 * `PUT /private-sessions/bookings/:id/accept` — the requester (or the athlete's payer) accepts
 * the proposed time. It is checked again under the coach's lock, booked, and only then the
 * commerce orders are placed (as a staff booking would). Anyone else gets `not_found`.
 */
export const acceptPrivateSession = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/private-sessions/bookings/:id/accept",
  },
  async (req: Idem & { id: string; priceSeen?: MoneyWire }): Promise<PrivateBookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("privateBooking", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "acceptPrivateSession",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const found = await withTenant(orm, a, (em) =>
            em.findOne(PrivateBookingRow, { id: req.id }, { filters: { scope: false } }),
          );
          if (!found) throw coded.notFound("scheduling_booking_not_found", "booking not found");
          const names = await athleteNames(found.athleteIds);
          const mine =
            found.createdBy === a.userID ||
            found.athleteIds.some((x) => names.get(x)?.payer === a.userID);
          if (!mine) throw coded.notFound("scheduling_booking_not_found", "booking not found");
          const out = await withTenant(orm, a, async (em) => {
            const b = await em.findOneOrFail(
              PrivateBookingRow,
              { id: req.id },
              { filters: { scope: false } },
            );
            const coaches = coachesOf(await allTeams(em));
            const coach = coaches.get(b.staffId);
            if (!coach) throw coded.notFound("scheduling_coach_not_found", "coach not found");
            if (b.status === "booked") return { b, coaches, coach, changed: false };
            if (b.status !== "proposed")
              throw coded.failedPrecondition(
                "scheduling_academy_has_not_proposed",
                "The academy hasn't proposed a time yet",
              );
            if (b.startsAt.getTime() <= Date.now())
              throw coded.failedPrecondition(
                "scheduling_that_time_has_passed_ask",
                "That time has passed — ask for a new one",
              );
            // The family accepts the price it was shown (`priceSeen`, optional: an old client sends
            // none and accepts as before). The server compares it with the caller's own price now,
            // the figure `ownPrice` carried, and never uses the client's number for anything else.
            if (req.priceSeen !== undefined && req.priceSeen !== null) {
              const own = ownShare({
                price:
                  b.priceMinor !== null && b.priceMinor !== undefined && b.currency
                    ? { amountMinor: b.priceMinor, currency: b.currency }
                    : null,
                athletes: b.athleteIds.map((id) => ({
                  id,
                  payerUserId: names.get(id)?.payer ?? null,
                })),
                callerUserId: a.userID,
              });
              if (!priceSeenMatches(own, req.priceSeen))
                throw coded.failedPrecondition(
                  "scheduling_private_session_price_changed",
                  "The price changed. Review the new price and accept again.",
                );
            }
            await requireStaffCleared([b.staffId], clearance, (x) =>
              recordAudit(a, a.tenantID, blockedAudit(coach.branchPath, "private_session", x)),
            );
            // ACA-1372: a private session is run by its one coach, who must be an adult in charge.
            await requireAdultInCharge([b.staffId], clearance, (refused) =>
              recordAudit(
                a,
                a.tenantID,
                noAdultAudit(coach.branchPath, "private_session", refused),
              ),
            );
            const minutes = (b.endsAt.getTime() - b.startsAt.getTime()) / MINUTE;
            await checkSlot(em, a, coach, b.athleteIds, b.startsAt, minutes);
            b.status = "booked";
            b.updatedAt = new Date();
            await em.flush();
            return { b, coaches, coach, changed: true };
          });
          // A retried accept resumes here when the orders didn't make it (idempotent per ref).
          if (out.changed || !out.b.orders.length)
            await placeOrders(a, out.b, out.coach.name, names);
          if (out.changed) {
            await recordAudit(a, a.tenantID, {
              action: "session.created",
              scopePath: out.b.scopePath,
              target: {
                type: "session",
                id: out.b.id,
                label: `Private session · ${out.coach.name}`,
              },
              changes: [
                { field: "status", before: "proposed", after: "booked", class: "public" },
                { field: "startsAt", after: out.b.startsAt.toISOString(), class: "public" },
                { field: "priceMinor", after: out.b.priceMinor ?? null, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
              dedupeKey: `private-session.created:${out.b.id}`,
            });
            await publishPrivate(a, out.b, "booked", true);
          }
          const hoursBefore = (await policy(a.tenantID)).cancelHoursBefore;
          const [view] = await bookingViews(
            a,
            [out.b],
            out.coaches,
            false,
            new Set(),
            new Set(out.b.athleteIds),
            hoursBefore,
          );
          return view!;
        },
      );
    }),
);

// --- no-show ------------------------------------------------------------------------------------

/**
 * `PUT /private-sessions/bookings/:id/no-show` — the athlete(s) did not come. The session's coach
 * (his own) or staff with `facilities.book` on the branch, once it has started. The academy's
 * `privateSessions.noShowFee` decides the money: `full` keeps the orders, `none` cancels them.
 * Marking twice is a no-op.
 */
export const markPrivateNoShow = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/private-sessions/bookings/:id/no-show",
  },
  async (req: Idem & { id: string }): Promise<PrivateBookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("privateBooking", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "markPrivateNoShow",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const pol = await policy(a.tenantID);
          const out = await withTenant(orm, a, async (em) => {
            const b = await em.findOne(
              PrivateBookingRow,
              { id: req.id },
              { filters: { scope: false } },
            );
            if (!b) throw coded.notFound("scheduling_booking_not_found", "booking not found");
            const staff = can(a, "facilities.book", b.scopePath);
            const own = new Set(staff ? [] : (await callerLinks(em, a)).staffIds);
            if (!staff && !own.has(b.staffId))
              throw coded.notFound("scheduling_booking_not_found", "booking not found");
            const coaches = coachesOf(await allTeams(em));
            if (b.status === "no_show") return { b, coaches, staff, own, changed: false };
            if (b.status === "cancelled" || isPending(b))
              throw coded.failedPrecondition(
                "scheduling_only_booked_session_can_be",
                "Only a booked session can be a no-show",
              );
            const now = new Date();
            if (b.startsAt.getTime() > now.getTime())
              throw coded.failedPrecondition(
                "scheduling_mark_no_show_once",
                "Mark a no-show once the session has started",
              );
            b.status = "no_show";
            b.noShowBy = a.userID;
            b.updatedAt = now;
            await em.flush();
            return { b, coaches, staff, own, changed: true };
          });
          if (out.changed) {
            const keep = pol.noShowFee === "full";
            if (!keep)
              for (const o of out.b.orders)
                await commerce.cancelExternalOrder({
                  externalRef: o.externalRef,
                  reason: `Private session ${out.b.id} no-show, no charge`,
                });
            await recordAudit(a, a.tenantID, {
              action: "session.no_show",
              scopePath: out.b.scopePath,
              target: {
                type: "session",
                id: out.b.id,
                label: `Private session · ${out.b.startsAt.toISOString().slice(0, 10)}`,
              },
              changes: [
                { field: "status", before: "booked", after: "no_show", class: "public" },
                { field: "ordersKept", after: keep, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
              dedupeKey: `private-session.no_show:${out.b.id}`,
            });
            await publishPrivate(a, out.b, "no_show", keep);
          }
          const [view] = await bookingViews(a, [out.b], out.coaches, out.staff, out.own);
          return view!;
        },
      );
    }),
);

// --- coach availability + rate ------------------------------------------------------------------

interface SaveCoachRequest extends Idem {
  staffId: string;
  availability: { weekday: number; from: string; to: string }[];
  hourlyRate: MoneyWire;
}

/** `PUT /private-sessions/coaches/:staffId` — weekly windows + hourly rate. facilities.book. */
export const savePrivateCoach = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/private-sessions/coaches/:staffId",
  },
  async (req: SaveCoachRequest): Promise<PrivateCoachViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("staff", req.staffId);
      const problems = availabilityProblems(req.availability);
      if (problems.length) throw coded.invalidArgument("scheduling_invalid_argument", problems[0]!);
      if (!Number.isSafeInteger(req.hourlyRate.amountMinor) || req.hourlyRate.amountMinor < 0)
        throw coded.invalidArgument(
          "scheduling_rate_is_whole_minor_units",
          "The rate is whole minor units ≥ 0",
        );
      if (!/^[A-Z]{3}$/.test(req.hourlyRate.currency))
        throw coded.invalidArgument(
          "scheduling_rate_s_currency_is_iso",
          "The rate's currency is ISO 4217",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "savePrivateCoach",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const coach = coachesOf(await allTeams(em)).get(req.staffId);
            if (!coach) throw coded.notFound("scheduling_coach_not_found", "coach not found");
            requirePermission(a, "facilities.book", coach.branchPath);
            const now = new Date();
            const windows = req.availability.map((w) => ({
              weekday: w.weekday,
              from: w.from,
              to: w.to,
            }));
            let row = await em.findOne(PrivateCoachRow, { staffId: req.staffId });
            if (!row)
              row = em.create(PrivateCoachRow, {
                staffId: req.staffId,
                tenantId: a.tenantID,
                availability: windows,
                hourlyRateMinor: req.hourlyRate.amountMinor,
                currency: req.hourlyRate.currency,
                updatedBy: a.userID,
                updatedAt: now,
              });
            else {
              row.availability = windows;
              row.hourlyRateMinor = req.hourlyRate.amountMinor;
              row.currency = req.hourlyRate.currency;
              row.updatedBy = a.userID;
              row.updatedAt = now;
            }
            await em.flush();
            const upcoming = await em.find(
              PrivateBookingRow,
              { staffId: req.staffId, status: "booked", startsAt: { $gte: now } },
              { filters: { scope: false } },
            );
            return { coach, row, upcoming };
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: out.coach.branchPath,
            target: {
              type: "settings",
              id: req.staffId,
              label: `Private sessions · ${out.coach.name}`,
            },
            changes: [
              { field: "availability", after: req.availability.length, class: "public" },
              { field: "hourlyRateMinor", after: req.hourlyRate.amountMinor, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                out.coach.branchPath,
                "private_coach",
                req.staffId,
                "update",
              ),
            ),
          );
          const cleared = (await blockedStaff([req.staffId], clearance)).length === 0;
          return coachView(out.coach, out.row, out.upcoming, req.hourlyRate.currency, cleared);
        },
      );
    }),
);

interface SaveAvailabilityRequest extends Idem {
  staffId: string;
  availability: { weekday: number; from: string; to: string }[];
}

/**
 * `PUT /private-sessions/coaches/:staffId/availability` — weekly windows only (spec 057 V.37: a
 * coach sets his own in the first run). The coach himself (his person link to the staff record)
 * or `facilities.book` on his branch; anyone else gets `not_found`. The rate is never touched: a
 * first save creates the profile at rate 0 in the reporting currency, and families still only
 * request — staff propose and price every request.
 */
export const savePrivateAvailability = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/private-sessions/coaches/:staffId/availability",
  },
  async (req: SaveAvailabilityRequest): Promise<PrivateCoachViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("staff", req.staffId);
      const problems = availabilityProblems(req.availability);
      if (problems.length) throw coded.invalidArgument("scheduling_invalid_argument", problems[0]!);
      const currency = await reportingCurrency();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "savePrivateAvailability",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const coach = coachesOf(await allTeams(em)).get(req.staffId);
            const mine = (await callerLinks(em, a)).staffIds.includes(req.staffId);
            if (!coach || !(mine || can(a, "facilities.book", coach.branchPath)))
              throw coded.notFound("scheduling_coach_not_found", "coach not found");
            const now = new Date();
            const windows = req.availability.map((w) => ({
              weekday: w.weekday,
              from: w.from,
              to: w.to,
            }));
            let row = await em.findOne(PrivateCoachRow, { staffId: req.staffId });
            if (!row)
              row = em.create(PrivateCoachRow, {
                staffId: req.staffId,
                tenantId: a.tenantID,
                availability: windows,
                hourlyRateMinor: 0,
                currency,
                updatedBy: a.userID,
                updatedAt: now,
              });
            else {
              row.availability = windows;
              row.updatedBy = a.userID;
              row.updatedAt = now;
            }
            await em.flush();
            const upcoming = await em.find(
              PrivateBookingRow,
              { staffId: req.staffId, status: "booked", startsAt: { $gte: now } },
              { filters: { scope: false } },
            );
            return { coach, row, upcoming };
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: out.coach.branchPath,
            target: {
              type: "settings",
              id: req.staffId,
              label: `Private sessions · ${out.coach.name}`,
            },
            changes: [{ field: "availability", after: req.availability.length, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          const cleared = (await blockedStaff([req.staffId], clearance)).length === 0;
          return coachView(out.coach, out.row, out.upcoming, currency, cleared);
        },
      );
    }),
);

// --- availability exceptions (spec 057 V.27 / C5) ------------------------------------------------

export interface AvailabilityExceptionWire {
  id: string;
  /** First and last local day away (inclusive, the academy calendar's zone). */
  from: string;
  until: string;
  reason: AvailabilityExceptionReason;
}

export interface AvailabilityExceptionsWire {
  exceptions: AvailabilityExceptionWire[];
  /** The academy calendar's IANA zone the days are read in. */
  timeZone: string;
}

/** Busy blocks a coach entered himself; leave comes from approvals, calendars from sync. */
const EXCEPTION = "exception";

/**
 * Inside `withTenant`: the coach record, when the caller is that coach (his person link) or books
 * on his branch (`facilities.book`); anyone else gets `not_found` (no existence leak).
 */
async function ownCoach(em: EntityManager, a: Caller, staffId: string): Promise<CoachRef> {
  const coach = coachesOf(await allTeams(em)).get(staffId);
  const mine = (await callerLinks(em, a)).staffIds.includes(staffId);
  if (!coach || !(mine || can(a, "facilities.book", coach.branchPath)))
    throw coded.notFound("scheduling_coach_not_found", "coach not found");
  return coach;
}

/** Inside `withTenant`: the coach's current and upcoming exceptions, earliest first. */
async function exceptionsOf(
  em: EntityManager,
  tenantId: string,
  staffId: string,
): Promise<AvailabilityExceptionsWire> {
  const { timeZone } = await loadCalendar(tenantId);
  const rows = await em.find(
    BusyRow,
    { staffId: staffId as never, provider: EXCEPTION, endsAt: { $gt: new Date() } },
    { orderBy: { startsAt: "asc" } },
  );
  return {
    timeZone,
    exceptions: rows.map((r) => ({
      id: r.id,
      from: localDateOf(r.startsAt, timeZone),
      // endsAt is the local midnight after the last day.
      until: localDateOf(new Date(r.endsAt.getTime() - 1), timeZone),
      reason: (r.reason ?? "other") as AvailabilityExceptionReason,
    })),
  };
}

/** Live: the coach's availability changed (ids only). */
function liveCoach(a: Caller, coach: CoachRef) {
  return announce(
    recordChanged.publish(
      recordChange(a.tenantID, coach.branchPath, "private_coach", coach.staffId, "update"),
    ),
  );
}

/**
 * `GET /private-sessions/coaches/:staffId/exceptions` — the coach's days away (today on). The
 * coach himself or staff who book on his branch; anyone else gets `not_found`.
 */
export const availabilityExceptions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/private-sessions/coaches/:staffId/exceptions",
  },
  async (req: { staffId: string }): Promise<AvailabilityExceptionsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("staff", req.staffId);
      return withTenant(await getOrm(), a, async (em) => {
        await ownCoach(em, a, req.staffId);
        return exceptionsOf(em, a.tenantID, req.staffId);
      });
    }),
);

interface AddExceptionRequest extends Idem {
  staffId: string;
  from: string;
  until: string;
  reason: string;
}

/**
 * `POST /private-sessions/coaches/:staffId/exceptions` — whole local days away (leave, a
 * tournament, other). Stored as a busy block, so the planner warns on a session that needs him
 * then and private sessions can't be booked with him. Existing bookings are not cancelled.
 */
export const addAvailabilityException = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/private-sessions/coaches/:staffId/exceptions",
  },
  async (req: AddExceptionRequest): Promise<AvailabilityExceptionsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("staff", req.staffId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addAvailabilityException",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const coach = await ownCoach(em, a, req.staffId);
            const { timeZone } = await loadCalendar(a.tenantID);
            const problems = exceptionProblems(req, localDateOf(new Date(), timeZone));
            if (problems.length)
              throw coded.invalidArgument("scheduling_invalid_argument", problems[0]!);
            const startsAt = zonedWallToUtc(`${req.from}T00:00`, timeZone);
            const next = new Date(Date.parse(`${req.until}T00:00:00Z`) + DAY)
              .toISOString()
              .slice(0, 10);
            const endsAt = zonedWallToUtc(`${next}T00:00`, timeZone);
            em.create(BusyRow, {
              id: randomUUID(),
              tenantId: a.tenantID as never,
              staffId: req.staffId as never,
              provider: EXCEPTION,
              startsAt,
              endsAt,
              reason: req.reason,
            });
            await em.flush();
            return { coach, list: await exceptionsOf(em, a.tenantID, req.staffId) };
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: out.coach.branchPath,
            target: {
              type: "settings",
              id: req.staffId,
              label: `Availability · ${out.coach.name}`,
            },
            changes: [{ field: "exceptions", after: out.list.exceptions.length, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          await liveCoach(a, out.coach);
          return out.list;
        },
      );
    }),
);

/** `DELETE /private-sessions/coaches/:staffId/exceptions/:id` — he is available again. */
export const removeAvailabilityException = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/private-sessions/coaches/:staffId/exceptions/:id",
  },
  async (req: {
    staffId: string;
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<AvailabilityExceptionsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("privateSessions", a.tenantID);
      fromPublicId("staff", req.staffId);
      if (!UUID.test(req.id))
        throw coded.notFound("scheduling_exception_not_found", "exception not found");
      const out = await withTenant(await getOrm(), a, async (em) => {
        const coach = await ownCoach(em, a, req.staffId);
        const gone = await em.nativeDelete(BusyRow, {
          id: req.id,
          staffId: req.staffId as never,
          provider: EXCEPTION,
        });
        if (!gone) throw coded.notFound("scheduling_exception_not_found", "exception not found");
        return { coach, list: await exceptionsOf(em, a.tenantID, req.staffId) };
      });
      await recordAudit(a, a.tenantID, {
        action: "settings.updated",
        scopePath: out.coach.branchPath,
        target: { type: "settings", id: req.staffId, label: `Availability · ${out.coach.name}` },
        changes: [{ field: "exceptions", after: out.list.exceptions.length, class: "public" }],
        idempotencyKey: req.idempotencyKey,
      });
      await liveCoach(a, out.coach);
      return out.list;
    }),
);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
