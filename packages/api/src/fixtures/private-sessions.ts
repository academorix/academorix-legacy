/**
 * The fixture adapter's Private sessions module (Schedule › Private sessions): coaches' weekly
 * availability and 1:1 / small-group bookings.
 *
 * A priced booking places one commerce order per athlete for that athlete's payer (the
 * membership payer, else the primary guardian) — commerce issues the invoice; nothing here
 * charges. Cancelling cancels the unpaid orders (their invoices go void); paid ones stay for a
 * refund in commerce. Seed bookings are placed lazily on the first read, so a session that
 * never opens this page never sees their orders. A coach sees only his own availability and
 * bookings, without payment. Audited as `session.created` / `session.cancelled`.
 */
import { availabilityProblems, type Id, type Iso, type Money, type User } from "@academorix/domain";

import { ApiError } from "../errors";
import {
  privateSessionPrice,
  type AvailabilityWindow,
  type PrivateBookingId,
  type PrivateBookingStatus,
  type PrivateBookingView,
  type PrivateCoachView,
  type PrivatePaymentStatus,
  type PrivateSessionsApi,
} from "../private-sessions";
import { auditSnapshot } from "./audit";
import { pageAccess, type PageModuleContext } from "./page-access";

type Methods = Pick<PrivateSessionsApi, keyof PrivateSessionsApi>;

interface Booking {
  id: PrivateBookingId;
  staffId: Id<"staff">;
  athleteIds: Id<"athlete">[];
  startsAt: Iso;
  endsAt: Iso;
  venue: string;
  status: "booked" | "cancelled";
  price: Money | null;
  orders: { orderId: string; athleteId: Id<"athlete">; payerUserId: Id<"user">; amount: Money }[];
  note: string | null;
  cancelReason: string | null;
  createdAt: Iso;
}

const DAY = 86_400_000;
const TZ = "Asia/Dubai";
const RATE: Money = { amountMinor: 25_000, currency: "AED" };

/** Weekly windows per coach (branch-local time). */
const AVAILABILITY: Readonly<Record<string, readonly Omit<AvailabilityWindow, "branchName">[]>> = {
  stf_daniel: [
    { weekday: 1, from: "15:00", to: "18:00" },
    { weekday: 3, from: "15:00", to: "18:00" },
    { weekday: 6, from: "09:00", to: "12:00" },
  ],
  stf_omar: [
    { weekday: 2, from: "16:00", to: "19:00" },
    { weekday: 4, from: "16:00", to: "19:00" },
  ],
  stf_lina: [
    { weekday: 1, from: "06:00", to: "08:00" },
    { weekday: 5, from: "07:00", to: "10:00" },
    { weekday: 7, from: "15:00", to: "18:00" },
  ],
};

const localParts = (iso: string) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 1;
  return { weekday, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
};
const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h! * 60 + m!;
};

export function privateSessionsModule(ctx: PageModuleContext): { methods: Methods } {
  const { world, now, currentUser, run, idempotent, recordAudit } = ctx;
  const access = pageAccess(world);
  const bookings: Booking[] = [];
  /** Weekly windows and rates per coach — seeded, then edited through `savePrivateCoach`. */
  const availability = new Map<string, Omit<AvailabilityWindow, "branchName">[]>(
    Object.entries(AVAILABILITY).map(([k, v]) => [k, v.map((w) => ({ ...w }))]),
  );
  const rates = new Map<string, Money>();
  const rateOf = (staffId: string): Money => rates.get(staffId) ?? RATE;
  let seq = 0;
  let seeded = false;

  const coachStaff = () =>
    world.staff.filter(
      (s) => availability.has(s.id) || s.title === "coach" || s.title === "head_coach",
    );
  const homeBranchOf = (staffId: string) => {
    const a = world.assignments.find((x) => x.staffId === staffId && x.endedOn === null);
    const t = a ? world.teams.find((x) => x.id === a.teamId) : undefined;
    return world.branches.find((b) => b.scopeId === t?.branchScopeId) ?? world.branches[0];
  };
  const windowsOf = (staffId: string): AvailabilityWindow[] =>
    (availability.get(staffId) ?? []).map((w) => ({
      ...w,
      branchName: homeBranchOf(staffId)?.name ?? "",
    }));

  const payerOf = (athleteId: string): Id<"user"> | null => {
    const m = world.memberships.find((x) => x.athleteId === athleteId && x.status !== "cancelled");
    if (m) return m.payerUserId;
    const g = world.guardians.find((x) => x.athleteId === athleteId);
    return (g?.userId as Id<"user"> | undefined) ?? null;
  };

  /** The next date (UTC ms) on `weekday` at `hhmm` local, `weeks` weeks from now (+4h offset). */
  const nextSlot = (weekday: number, hhmm: string, weeks: number) => {
    const d = new Date(now().getTime() + weeks * 7 * DAY);
    const localNow = localParts(d.toISOString()).weekday;
    const days = (weekday - localNow + 7) % 7 || 7;
    const day = new Date(d.getTime() + days * DAY);
    const [h, m] = hhmm.split(":").map(Number);
    day.setUTCHours(h! - 4, m!, 0, 0); // Asia/Dubai is UTC+4 all year
    return day.toISOString();
  };

  function place(b: Booking, actor: Id<"user">) {
    if (!b.price) return;
    const share: Money = {
      amountMinor: Math.round(b.price.amountMinor / b.athleteIds.length),
      currency: b.price.currency,
    };
    const branch = homeBranchOf(b.staffId);
    const coach = world.staff.find((s) => s.id === b.staffId)?.displayName ?? "Coach";
    for (const athleteId of b.athleteIds) {
      const payer = payerOf(athleteId);
      if (!payer) continue;
      const o = ctx.commerce.placeOrder(
        {
          payerUserId: payer,
          scopeId: branch?.scopeId,
          lines: [
            {
              productId: null,
              kind: "event",
              description: `Private session with ${coach} · ${b.startsAt.slice(0, 10)}`,
              unitMinor: share.amountMinor,
              quantity: 1,
              athleteId,
            },
          ],
          note: `Private session ${b.id}`,
          submit: true,
        },
        actor,
      );
      b.orders.push({ orderId: o.id, athleteId, payerUserId: payer, amount: share });
    }
  }

  function seed() {
    if (seeded) return;
    seeded = true;
    const owner = [...world.consoleRoles.entries()].find(([, r]) => r === "owner")?.[0];
    const actor = (owner ?? world.users[0]!.id) as Id<"user">;
    const athletesOf = (teamId: string) =>
      world.enrollments
        .filter((e) => e.teamId === teamId && e.endedOn === null)
        .map((e) => e.athleteId);
    const plan: [Id<"staff">, string, number, number, number][] = [
      // staff, team, weekday, week offset (−1 = last week), athletes
      ["stf_daniel", "tea_u12g", 1, 0, 1],
      ["stf_daniel", "tea_tennis", 3, 0, 2],
      ["stf_omar", "tea_u10", 2, 0, 1],
      ["stf_lina", "tea_swim", 5, 1, 1],
      ["stf_daniel", "tea_u12g", 6, -1, 1],
    ];
    plan.forEach(([staffId, teamId, weekday, weeks, n], i) => {
      const w = (availability.get(staffId) ?? []).find((x) => x.weekday === weekday);
      if (!w) return;
      const ids = athletesOf(teamId).slice(i, i + n) as Id<"athlete">[];
      if (!ids.length) return;
      const startsAt = nextSlot(weekday, w.from, weeks);
      const b: Booking = {
        id: `pvb_${String(++seq).padStart(3, "0")}`,
        staffId,
        athleteIds: ids,
        startsAt,
        endsAt: new Date(Date.parse(startsAt) + 60 * 60_000).toISOString(),
        venue: homeBranchOf(staffId)?.name ?? "Main venue",
        status: "booked",
        price: privateSessionPrice(RATE, 60, ids.length),
        orders: [],
        note: i === 1 ? "Serve and return — both players asked for it" : null,
        cancelReason: null,
        createdAt: new Date(Date.parse(startsAt) - 5 * DAY).toISOString(),
      };
      bookings.push(b);
      place(b, actor);
    });
  }

  // --- views ---------------------------------------------------------------------------------
  const statusOf = (b: Booking): PrivateBookingStatus =>
    b.status === "cancelled"
      ? "cancelled"
      : b.endsAt <= now().toISOString()
        ? "completed"
        : "booked";
  const RANK: Record<PrivatePaymentStatus, number> = {
    overdue: 4,
    unpaid: 3,
    paid: 2,
    void: 1,
    free: 0,
  };

  function view(b: Booking, u: User): PrivateBookingView {
    const coach = world.staff.find((s) => s.id === b.staffId);
    const seePay = access.isWorkspace(u);
    const invoices = b.orders.map((o) => {
      const order = ctx.commerce.orderOf(o.orderId);
      const inv = order?.invoiceId
        ? world.invoices.find((x) => x.id === order.invoiceId)
        : undefined;
      return {
        orderId: o.orderId,
        invoiceId: inv?.id ?? null,
        invoiceNumber: inv?.number ?? null,
        status: inv?.status ?? ("pending" as const),
        payerName: access.userName(o.payerUserId),
        amount: o.amount,
      };
    });
    const payStatus = (s: string): PrivatePaymentStatus =>
      s === "paid" ? "paid" : s === "overdue" ? "overdue" : s === "void" ? "void" : "unpaid";
    const status: PrivatePaymentStatus = invoices.length
      ? invoices.map((i) => payStatus(i.status)).sort((a, b2) => RANK[b2] - RANK[a])[0]!
      : "free";
    const st = statusOf(b);
    return {
      id: b.id,
      coach: { staffId: b.staffId, name: coach?.displayName ?? "Coach" },
      athletes: b.athleteIds.map((id) => ({ id, name: access.athleteName(id) })),
      kind: b.athleteIds.length > 1 ? "small_group" : "one_to_one",
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      venue: b.venue,
      status: st,
      price: b.price,
      payment: seePay ? { status, invoices } : null,
      note: b.note,
      cancelReason: b.cancelReason,
      can: { cancel: st === "booked" && access.can(u, "facilities.book") && seePay },
    };
  }

  function coachView(s: (typeof world.staff)[number]): PrivateCoachView {
    const weekStart = now().toISOString();
    const weekEnd = new Date(now().getTime() + 7 * DAY).toISOString();
    return {
      staffId: s.id,
      name: s.displayName,
      sports: s.sports,
      availability: windowsOf(s.id),
      hourlyRate: rateOf(s.id),
      bookedMinutesThisWeek: bookings
        .filter(
          (b) =>
            b.staffId === s.id &&
            b.status === "booked" &&
            b.startsAt >= weekStart &&
            b.startsAt < weekEnd,
        )
        .reduce((n, b) => n + (Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 60_000, 0),
    };
  }

  const ownStaffId = (u: User) => access.staffOf(u)?.id ?? null;
  const visible = (u: User) => {
    if (access.isWorkspace(u)) return null;
    if (access.isCoach(u)) return ownStaffId(u);
    throw new ApiError("permission_denied", "This account has no console access");
  };

  const methods: Methods = {
    privateSessions: () =>
      run(() => {
        seed();
        const u = currentUser();
        const only = visible(u);
        const coaches = coachStaff()
          .filter((s) => only === null || s.id === only)
          .map(coachView);
        return {
          coaches,
          bookings: bookings
            .filter((b) => only === null || b.staffId === only)
            .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
            .map((b) => view(b, u)),
          can: {
            book: access.isWorkspace(u) && access.can(u, "facilities.book"),
            seePayments: access.isWorkspace(u),
          },
        };
      }),

    createPrivateBooking: (input) =>
      idempotent("createPrivateBooking", input.idempotencyKey, () => {
        seed();
        const u = currentUser();
        access.requireWorkspace(u);
        access.need(u, "facilities.book", "book private sessions");
        const coach = world.staff.find((s) => s.id === input.staffId);
        if (!coach || !availability.get(coach.id)?.length)
          throw new ApiError("invalid_argument", "Choose a coach who takes private sessions", [
            { field: "staffId", message: "Required" },
          ]);
        const ids = [...new Set(input.athleteIds)];
        if (ids.length < 1 || ids.length > 4)
          throw new ApiError("invalid_argument", "Book 1 to 4 athletes", [
            { field: "athleteIds", message: "1–4 athletes" },
          ]);
        for (const id of ids)
          if (!world.athletes.some((a) => a.id === id && a.status === "active"))
            throw new ApiError("invalid_argument", "Only active athletes can be booked", [
              { field: "athleteIds", message: `${access.athleteName(id)} isn't active` },
            ]);
        const start = Date.parse(input.startsAt);
        if (Number.isNaN(start) || input.startsAt <= now().toISOString())
          throw new ApiError("invalid_argument", "Pick a time in the future", [
            { field: "startsAt", message: "In the future" },
          ]);
        if (![30, 45, 60, 90].includes(input.durationMinutes))
          throw new ApiError("invalid_argument", "30, 45, 60 or 90 minutes");
        const startsAt = new Date(start).toISOString();
        const endsAt = new Date(start + input.durationMinutes * 60_000).toISOString();
        const a = localParts(startsAt);
        const end = a.minutes + input.durationMinutes;
        const inWindow = (availability.get(coach.id) ?? []).some(
          (w) =>
            w.weekday === a.weekday && a.minutes >= toMinutes(w.from) && end <= toMinutes(w.to),
        );
        if (!inWindow)
          throw new ApiError("failed_precondition", `${coach.displayName} isn't available then`, [
            { field: "startsAt", message: "Outside the coach's availability" },
          ]);
        const clash = bookings.find(
          (b) =>
            b.status === "booked" &&
            (b.staffId === coach.id || b.athleteIds.some((x) => ids.includes(x))) &&
            b.startsAt < endsAt &&
            startsAt < b.endsAt,
        );
        if (clash)
          throw new ApiError(
            "failed_precondition",
            "That time clashes with another private session",
            [{ field: "startsAt", message: "Already booked" }],
          );
        const b: Booking = {
          id: `pvb_${String(++seq).padStart(3, "0")}`,
          staffId: coach.id,
          athleteIds: ids,
          startsAt,
          endsAt,
          venue: input.venue?.trim() || homeBranchOf(coach.id)?.name || "Main venue",
          status: "booked",
          price:
            input.charge === false
              ? null
              : privateSessionPrice(rateOf(coach.id), input.durationMinutes, ids.length),
          orders: [],
          note: input.note?.trim() || null,
          cancelReason: null,
          createdAt: now().toISOString(),
        };
        bookings.push(b);
        place(b, u.id);
        recordAudit({
          action: "session.created",
          target: {
            type: "session",
            id: b.id,
            label: `Private session · ${coach.displayName} · ${ids.map(access.athleteName).join(", ")}`,
          },
          after: b,
          idempotencyKey: input.idempotencyKey,
          scopePath: world.scopes.find((s) => s.id === homeBranchOf(coach.id)?.scopeId)?.path,
        });
        return view(b, u);
      }),

    cancelPrivateBooking: (input) =>
      idempotent("cancelPrivateBooking", input.idempotencyKey, () => {
        seed();
        const u = currentUser();
        access.requireWorkspace(u);
        access.need(u, "facilities.book", "cancel private sessions");
        const b = bookings.find((x) => x.id === input.bookingId);
        if (!b) throw new ApiError("not_found", "Booking not found");
        if (b.status === "cancelled") return view(b, u);
        if (statusOf(b) !== "booked")
          throw new ApiError(
            "failed_precondition",
            "A session that has happened can't be cancelled",
          );
        if (!input.reason.trim())
          throw new ApiError("invalid_argument", "Give a reason", [
            { field: "reason", message: "Required" },
          ]);
        const before = auditSnapshot(b);
        b.status = "cancelled";
        b.cancelReason = input.reason.trim();
        for (const o of b.orders)
          ctx.commerce.cancelUnpaidOrder(o.orderId, u.id, `Private session ${b.id} cancelled`);
        recordAudit({
          action: "session.cancelled",
          target: {
            type: "session",
            id: b.id,
            label: `Private session · ${b.startsAt.slice(0, 10)}`,
          },
          before,
          after: b,
          reason: b.cancelReason,
          idempotencyKey: input.idempotencyKey,
        });
        return view(b, u);
      }),

    savePrivateCoach: (input) =>
      idempotent("savePrivateCoach", input.idempotencyKey, () => {
        const u = currentUser();
        access.requireWorkspace(u);
        access.need(u, "facilities.book", "set private-session availability");
        const coach = world.staff.find((s) => s.id === input.staffId);
        if (!coach) throw new ApiError("not_found", "Coach not found");
        const problems = availabilityProblems(input.availability);
        if (problems.length)
          throw new ApiError("invalid_argument", problems[0]!, [
            { field: "availability", message: problems[0]! },
          ]);
        const r = input.hourlyRate;
        if (!Number.isSafeInteger(r.amountMinor) || r.amountMinor < 0)
          throw new ApiError("invalid_argument", "The rate is whole minor units ≥ 0", [
            { field: "hourlyRate", message: "Whole minor units" },
          ]);
        availability.set(
          coach.id,
          input.availability.map((w) => ({ weekday: w.weekday, from: w.from, to: w.to })),
        );
        rates.set(coach.id, { amountMinor: r.amountMinor, currency: r.currency });
        recordAudit({
          action: "settings.updated",
          target: {
            type: "settings",
            id: coach.id,
            label: `Private sessions · ${coach.displayName}`,
          },
          after: { availability: input.availability, hourlyRate: r },
          idempotencyKey: input.idempotencyKey,
        });
        return coachView(coach);
      }),
  };
  return { methods };
}
