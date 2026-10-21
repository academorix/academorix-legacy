import {
  availabilityProblems,
  PRIVATE_SESSION_CANCEL_HOURS_DEFAULT,
  PRIVATE_SESSION_DURATIONS,
  PRIVATE_SESSION_MAX_ATHLETES,
  privateCancelWindow,
  privateSessionPrice,
  withinAvailability,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";
import { commerce, people, safety, settings, tenancy } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import {
  blockedAudit,
  blockedStaff,
  requireStaffCleared,
  type ClearanceCall,
} from "../../lib/staff-clearance";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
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
} from "./entities";
import { privateBookingChanged, type PrivateBookingChangedV1 } from "./events";
import { callerLinks, loadCalendar } from "./model";
import { getOrm } from "./orm";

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
  status: "booked" | "completed" | "cancelled" | "no_show";
  price: MoneyWire | null;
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
  can: { cancel: boolean; markNoShow: boolean };
  /**
   * For the paying guardian while he may cancel: free until `freeUntil`; after it the cancel is
   * late and `fee` (his own orders, null when free) stays to pay. Null for staff and others.
   */
  cancelQuote: { freeUntil: string; late: boolean; fee: MoneyWire | null } | null;
}

export interface PrivateSessionsBoardWire {
  coaches: PrivateCoachViewWire[];
  bookings: PrivateBookingViewWire[];
  can: { book: boolean; seePayments: boolean };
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
    throw APIError.permissionDenied("Private sessions are for staff, coaches and families");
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

function statusOf(b: PrivateBooking, now: Date): PrivateBookingViewWire["status"] {
  if (b.status === "cancelled") return "cancelled";
  if (b.status === "no_show") return "no_show";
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
  return rows.map((b) => {
    const st = statusOf(b, now);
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
    const canCancel =
      st === "booked" && (staffOn(b) || (isPayer(b) && b.startsAt.getTime() > now.getTime()));
    const payerCancel = canCancel && !staffOn(b);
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
      price:
        b.priceMinor !== null && b.priceMinor !== undefined && b.currency
          ? { amountMinor: b.priceMinor, currency: b.currency }
          : null,
      payment: staff || (family !== null && invoices.length) ? { status: pay, invoices } : null,
      note: b.note ?? null,
      cancelReason: b.cancelReason ?? null,
      lateCancel: b.lateCancel ?? false,
      can: {
        cancel: canCancel,
        markNoShow:
          st !== "cancelled" &&
          st !== "no_show" &&
          b.startsAt.getTime() <= now.getTime() &&
          (staffOn(b) || own.has(b.staffId)),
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

async function publishPrivate(
  a: Caller,
  b: PrivateBooking,
  kind: PrivateBookingChangedV1["kind"],
  ordersKept: boolean,
): Promise<void> {
  await privateBookingChanged.publish({
    version: 1,
    dedupeKey: `private-booking.${kind}:${b.id}`,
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

// --- the board ----------------------------------------------------------------------------------

/** `GET /private-sessions` — coaches with availability and every booking (a coach: his own). */
export const privateSessions = api(
  { expose: true, auth: true, method: "GET", path: "/private-sessions" },
  async (): Promise<PrivateSessionsBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const got = await withTenant(orm, a, async (em) => {
        const v = await viewer(em, a);
        const coaches = coachesOf(await allTeams(em));
        const profiles = await em.find(PrivateCoachRow, {});
        return { v, coaches, profiles };
      });
      const { v, coaches, profiles } = got;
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
      const blocked = new Set(
        (
          await blockedStaff(
            visibleCoaches.map((c) => c.staffId),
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
        ),
        can: { book: v.staff, seePayments: v.staff },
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
  { expose: true, auth: true, method: "POST", path: "/private-sessions/bookings" },
  async (req: CreateBookingRequest): Promise<PrivateBookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      // Staff only: a family (it reads the board since row 4.36) is refused before its input is
      // validated (api-e2e, ACA-482); the coach's branch is checked below.
      if (!a.grantedPaths.some((p) => can(a, "facilities.book", p)))
        throw APIError.permissionDenied("missing permission facilities.book");
      fromPublicId("staff", req.staffId);
      const ids = [...new Set(req.athleteIds)];
      if (ids.length < 1 || ids.length > PRIVATE_SESSION_MAX_ATHLETES)
        throw APIError.invalidArgument(`Book 1 to ${PRIVATE_SESSION_MAX_ATHLETES} athletes`);
      for (const id of ids) fromPublicId("athlete", id);
      if (!PRIVATE_SESSION_DURATIONS.includes(req.durationMinutes))
        throw APIError.invalidArgument("30, 45, 60 or 90 minutes");
      const start = Date.parse(req.startsAt);
      if (Number.isNaN(start) || start <= Date.now())
        throw APIError.invalidArgument("Pick a time in the future");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "createPrivateBooking", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const names = await athleteNames(ids);
          for (const id of ids)
            if (names.get(id)?.status !== "active")
              throw APIError.invalidArgument("Only active athletes can be booked");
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
            if (!coach) throw APIError.notFound("coach not found");
            if (resumed) return { booking: resumed, coach, coaches, rate: null };
            requirePermission(a, "facilities.book", coach.branchPath);
            await requireStaffCleared([req.staffId], clearance, (b) =>
              recordAudit(a, a.tenantID, blockedAudit(coach.branchPath, "private_session", b)),
            );
            if (!coach.branchScopeId)
              throw APIError.failedPrecondition("The coach's team isn't under a branch");
            const profile = await em.findOne(PrivateCoachRow, { staffId: req.staffId });
            if (!profile?.availability.length)
              throw APIError.failedPrecondition(`${coach.name} doesn't take private sessions`);
            const { timeZone } = await loadCalendar(em, a.tenantID);
            if (
              !withinAvailability(
                profile.availability,
                startsAt.toISOString(),
                req.durationMinutes,
                timeZone,
              )
            )
              throw APIError.failedPrecondition(`${coach.name} isn't available then`);
            // One booking at a time per coach (the clash check and the insert are atomic).
            await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
              `private-session|${req.staffId}`,
            ]);
            const overlap = { startsAt: { $lt: endsAt }, endsAt: { $gt: startsAt } };
            const clash = await em.find(
              PrivateBookingRow,
              { status: "booked", ...overlap },
              { filters: { scope: false } },
            );
            if (
              clash.some(
                (b) => b.staffId === req.staffId || b.athleteIds.some((x) => ids.includes(x)),
              )
            )
              throw APIError.failedPrecondition("That time clashes with another private session");
            const sessions = await em.find(
              EventRow,
              { status: "scheduled", ...overlap },
              { filters: { scope: false } },
            );
            if (sessions.some((e) => e.coachStaffIds.includes(req.staffId)))
              throw APIError.failedPrecondition(`${coach.name} is coaching a session then`);
            const busy = await em.count(BusyRow, { staffId: req.staffId, ...overlap });
            if (busy > 0)
              throw APIError.failedPrecondition(`${coach.name}'s calendar is busy then`);
            const rate = { amountMinor: profile.hourlyRateMinor, currency: profile.currency };
            const price =
              req.charge === false || rate.amountMinor === 0
                ? null
                : privateSessionPrice(rate, req.durationMinutes, ids.length);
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
          // Orders after the booking commits: idempotent per ref, so a retry resumes here.
          if (b.priceMinor && b.currency) {
            const share = Math.round(b.priceMinor / b.athleteIds.length);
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
                    description: `Private session with ${made.coach.name} · ${b.startsAt.toISOString().slice(0, 10)}`,
                    unitMinor: share,
                    athleteId,
                  },
                ],
                note: `Private session ${b.id}`,
              });
              placed.push({ externalRef: ref, athleteId, payerUserId: payer, amountMinor: share });
            }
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
  { expose: true, auth: true, method: "PUT", path: "/private-sessions/bookings/:id/cancel" },
  async (req: Idem & { id: string; reason: string }): Promise<PrivateBookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("privateBooking", req.id);
      const reason = req.reason.trim();
      if (!reason) throw APIError.invalidArgument("Give a reason");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "cancelPrivateBooking", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const found = await withTenant(orm, a, (em) =>
            em.findOne(PrivateBookingRow, { id: req.id }, { filters: { scope: false } }),
          );
          if (!found) throw APIError.notFound("booking not found");
          const staff = can(a, "facilities.book", found.scopePath);
          if (!staff) {
            const names = await athleteNames(found.athleteIds);
            const payer =
              found.orders.some((o) => o.payerUserId === a.userID) ||
              found.athleteIds.some((x) => names.get(x)?.payer === a.userID);
            if (!payer) throw APIError.notFound("booking not found");
          }
          const hoursBefore = staff ? 0 : (await policy(a.tenantID)).cancelHoursBefore;
          const out = await withTenant(orm, a, async (em) => {
            const b = await em.findOneOrFail(
              PrivateBookingRow,
              { id: req.id },
              { filters: { scope: false } },
            );
            const coaches = coachesOf(await allTeams(em));
            if (b.status === "cancelled") return { b, coaches, changed: false };
            const now = new Date();
            if (statusOf(b, now) !== "booked")
              throw APIError.failedPrecondition("A session that has happened can't be cancelled");
            const window = staff ? "free" : privateCancelWindow(b.startsAt, now, hoursBefore);
            if (window === "started")
              throw APIError.failedPrecondition("A session that has started can't be cancelled");
            b.status = "cancelled";
            b.cancelReason = reason;
            b.lateCancel = window === "late";
            b.updatedAt = now;
            await em.flush();
            return { b, coaches, changed: true };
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
                { field: "status", before: "booked", after: "cancelled", class: "public" },
                { field: "lateCancel", after: out.b.lateCancel, class: "public" },
              ],
              reason,
              idempotencyKey: req.idempotencyKey,
              dedupeKey: `private-session.cancelled:${out.b.id}`,
            });
            await publishPrivate(a, out.b, "cancelled", out.b.lateCancel);
          }
          const [view] = await bookingViews(a, [out.b], out.coaches, staff);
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
  { expose: true, auth: true, method: "PUT", path: "/private-sessions/bookings/:id/no-show" },
  async (req: Idem & { id: string }): Promise<PrivateBookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("privateBooking", req.id);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "markPrivateNoShow", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const pol = await policy(a.tenantID);
          const out = await withTenant(orm, a, async (em) => {
            const b = await em.findOne(
              PrivateBookingRow,
              { id: req.id },
              { filters: { scope: false } },
            );
            if (!b) throw APIError.notFound("booking not found");
            const staff = can(a, "facilities.book", b.scopePath);
            const own = new Set(staff ? [] : (await callerLinks(em, a)).staffIds);
            if (!staff && !own.has(b.staffId)) throw APIError.notFound("booking not found");
            const coaches = coachesOf(await allTeams(em));
            if (b.status === "no_show") return { b, coaches, staff, own, changed: false };
            if (b.status === "cancelled")
              throw APIError.failedPrecondition("A cancelled session can't be a no-show");
            const now = new Date();
            if (b.startsAt.getTime() > now.getTime())
              throw APIError.failedPrecondition("Mark a no-show once the session has started");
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
  { expose: true, auth: true, method: "PUT", path: "/private-sessions/coaches/:staffId" },
  async (req: SaveCoachRequest): Promise<PrivateCoachViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("staff", req.staffId);
      const problems = availabilityProblems(req.availability);
      if (problems.length) throw APIError.invalidArgument(problems[0]!);
      if (!Number.isSafeInteger(req.hourlyRate.amountMinor) || req.hourlyRate.amountMinor < 0)
        throw APIError.invalidArgument("The rate is whole minor units ≥ 0");
      if (!/^[A-Z]{3}$/.test(req.hourlyRate.currency))
        throw APIError.invalidArgument("The rate's currency is ISO 4217");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "savePrivateCoach", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const coach = coachesOf(await allTeams(em)).get(req.staffId);
            if (!coach) throw APIError.notFound("coach not found");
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
          const cleared = (await blockedStaff([req.staffId], clearance)).length === 0;
          return coachView(out.coach, out.row, out.upcoming, req.hourlyRate.currency, cleared);
        },
      );
    }),
);
