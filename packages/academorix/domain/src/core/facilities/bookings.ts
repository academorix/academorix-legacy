/**
 * Facility bookings: internal holds ("keep Pitch 2 for the open day") and hires
 * (a family's birthday party, a corporate five-a-side league). Every booking is
 * checked against the SAME conflict engine sessions use (`detectConflicts`), with
 * sessions, other bookings and blocks as the calendar — and the reverse: sessions
 * see bookings and blocks through `facilityScheduleSlots`, so neither side can
 * double-book the other.
 */
import type { Id, Iso } from "../ids";
import {
  detectConflicts,
  type Conflict,
  type ConflictKind,
  type ConflictSeverity,
  type ScheduleSlot,
} from "../scheduling/conflicts";
import {
  describeResource,
  type CalendarBreak,
  type SchedulingResource,
} from "../scheduling/resources";
import { formatRange, localDateOf } from "../scheduling/timezone";
import {
  blocksAffecting,
  effectiveHours,
  FACILITY_BLOCK_LABEL,
  publicRulesOf,
  type FacilityBlock,
  type FacilityProfile,
} from "./facilities";
import { isOpenDuring } from "./hours";
import type { FacilityQuote } from "./pricing";

export type FacilityBookingKind = "hold" | "hire";
export type FacilityBookingStatus = "held" | "pending_payment" | "confirmed" | "cancelled";

export const BOOKING_STATUS_LABEL: Readonly<Record<FacilityBookingStatus, string>> = {
  held: "Held",
  pending_payment: "Awaiting payment",
  confirmed: "Confirmed",
  cancelled: "Cancelled",
};

/** Who a booking is for. External hirers have no account; only members get an order today. */
export type BookingCustomer =
  | { kind: "internal"; label: string }
  | { kind: "member"; userId: Id<"user">; name: string }
  | {
      kind: "external";
      name: string;
      email: string | null;
      phone: string | null;
      /**
       * True once the retention job cleared the hirer's contact, 24 months after the hire (ACA-749): show "hirer
       * removed", never `name`. The server sets it; a fixture may leave it out (not removed).
       */
      removed?: boolean;
    };

export interface FacilityBooking {
  id: Id<"facilityBooking">;
  resourceId: Id<"resource">;
  kind: FacilityBookingKind;
  status: FacilityBookingStatus;
  title: string;
  start: Iso;
  end: Iso;
  /** People on the space at once (counts against a shared pool's capacity). */
  headcount: number;
  customer: BookingCustomer;
  /** Hires only: the price when booked (kept — later price changes don't rewrite it). */
  quote: FacilityQuote | null;
  /** The commerce order a member hire was billed through. */
  orderId: string | null;
  source: "console" | "family";
  createdByUserId: Id<"user">;
  createdAt: Iso;
  cancelledAt: Iso | null;
  cancelReason: string | null;
  version: number;
}

export const BOOKING_TRANSITIONS: Readonly<
  Record<FacilityBookingStatus, readonly FacilityBookingStatus[]>
> = {
  held: ["cancelled"],
  pending_payment: ["confirmed", "cancelled"],
  confirmed: ["cancelled"],
  cancelled: [],
};

export const canTransitionBooking = (from: FacilityBookingStatus, to: FacilityBookingStatus) =>
  BOOKING_TRANSITIONS[from].includes(to);

export const isLiveBooking = (b: Pick<FacilityBooking, "status">) => b.status !== "cancelled";

/** The first status of a new booking. */
/** A hire billed through an order waits for payment; holds and offline-billed hires don't. */
export const initialBookingStatus = (
  kind: FacilityBookingKind,
  awaitsPayment: boolean,
): FacilityBookingStatus =>
  kind === "hold" ? "held" : awaitsPayment ? "pending_payment" : "confirmed";

// --- the calendar the engine sees -------------------------------------------------------------

/** Placeholder team ids keep bookings / blocks inside `ScheduleSlot` without a real team. */
const bookingTeam = (id: string) => `tea_fbk_${id.slice(4)}` as Id<"team">;
const blockTeam = (id: string) => `tea_fbl_${id.slice(4)}` as Id<"team">;

export function bookingSlot(b: FacilityBooking): ScheduleSlot {
  return {
    id: b.id,
    title: b.kind === "hold" ? `Hold — ${b.title}` : `Hire — ${b.title}`,
    teamId: bookingTeam(b.id),
    start: b.start,
    end: b.end,
    resourceIds: [b.resourceId],
    coachStaffIds: [],
    status: isLiveBooking(b) ? "scheduled" : "cancelled",
  };
}

export function blockSlot(b: FacilityBlock): ScheduleSlot {
  return {
    id: b.id,
    title: `${FACILITY_BLOCK_LABEL[b.kind]} — ${b.reason}`,
    teamId: blockTeam(b.id),
    start: b.start,
    end: b.end,
    resourceIds: [b.resourceId],
    coachStaffIds: [],
    status: "scheduled",
  };
}

/**
 * What scheduling adds to its conflict context so sessions see facilities: every live
 * booking and block as a slot, and each booking's headcount as a synthetic roster (ids
 * unique per booking, so they never look like athletes in two places).
 */
export function facilityScheduleSlots(
  bookings: readonly FacilityBooking[],
  blocks: readonly FacilityBlock[],
): { slots: ScheduleSlot[]; rosters: Record<string, Id<"athlete">[]> } {
  const live = bookings.filter(isLiveBooking);
  return {
    slots: [...live.map(bookingSlot), ...blocks.map(blockSlot)],
    rosters: Object.fromEntries(
      live.map((b) => [
        bookingTeam(b.id),
        Array.from(
          { length: b.headcount },
          (_, i) => `ath_fbk_${b.id.slice(4)}_${i}` as Id<"athlete">,
        ),
      ]),
    ),
  };
}

// --- checking a booking -------------------------------------------------------------------------

export type FacilityIssueKind =
  | ConflictKind
  | "not_bookable"
  | "closed_hours"
  | "blocked"
  | "closed_day"
  | "headcount"
  | "public_rules";

export interface BookingIssue {
  kind: FacilityIssueKind;
  severity: ConflictSeverity;
  message: string;
  /** The session / booking / block it clashes with. */
  withId?: string;
}

export interface BookingDraft {
  /** Set when re-checking an existing booking (it's ignored as its own clash). */
  id?: string;
  resourceId: Id<"resource">;
  start: Iso;
  end: Iso;
  headcount: number;
  title: string;
}

export interface FacilityCheckContext {
  resources: readonly SchedulingResource[];
  profiles: readonly FacilityProfile[];
  blocks: readonly FacilityBlock[];
  bookings: readonly FacilityBooking[];
  /** Every session on the calendar (scheduling's slots). */
  sessions: readonly ScheduleSlot[];
  /** Session rosters (teamId → athlete ids) — shared-capacity maths. */
  rosters: Readonly<Record<string, readonly Id<"athlete">[]>>;
  timeZone: string;
  breaks?: readonly CalendarBreak[];
  now?: Date;
  /** Apply the facility's public booking rules (a family booking in the app). */
  publicBooking?: boolean;
}

const MINUTE = 60_000;

/** Every problem with a booking, blocking ones first. Pure — the console runs it live. */
export function checkBooking(draft: BookingDraft, ctx: FacilityCheckContext): BookingIssue[] {
  const out: BookingIssue[] = [];
  const res = ctx.resources.find((r) => r.id === draft.resourceId);
  if (!res || res.kind === "coach")
    return [{ kind: "not_bookable", severity: "block", message: "Choose a space to book" }];
  const label = describeResource(res, ctx.resources);
  const tz = ctx.timeZone;
  if (!(draft.start < draft.end))
    return [
      { kind: "invalid_time", severity: "block", message: "A booking must end after it starts" },
    ];
  if (ctx.now && new Date(draft.start) < ctx.now)
    out.push({
      kind: "in_the_past",
      severity: "block",
      message: "Bookings can't start in the past",
    });
  if (!Number.isInteger(draft.headcount) || draft.headcount < 1)
    out.push({ kind: "headcount", severity: "block", message: "Headcount must be at least 1" });

  const hours = effectiveHours(res.id, ctx.resources, ctx.profiles).hours;
  if (!isOpenDuring(hours, draft.start, draft.end, tz, (i) => localDateOf(i, tz)))
    out.push({
      kind: "closed_hours",
      severity: "block",
      message: `${label} isn't open for the whole of ${formatRange(draft.start, draft.end, tz)}`,
    });

  for (const b of blocksAffecting(res.id, draft.start, draft.end, ctx.blocks, ctx.resources))
    out.push({
      kind: "blocked",
      severity: "block",
      withId: b.id,
      message: `${describeResource(
        ctx.resources.find((r) => r.id === b.resourceId) ?? res,
        ctx.resources,
      )}: ${FACILITY_BLOCK_LABEL[b.kind].toLowerCase()} — ${b.reason}`,
    });

  const day = localDateOf(draft.start, tz);
  const closed = (ctx.breaks ?? []).find((b) => b.closed && b.startsOn <= day && day <= b.endsOn);
  if (closed)
    out.push({
      kind: "closed_day",
      severity: "block",
      message: `The academy is closed — ${closed.name}`,
    });

  if (ctx.publicBooking) {
    const rules = publicRulesOf(res.id, ctx.profiles);
    const minutes = (Date.parse(draft.end) - Date.parse(draft.start)) / MINUTE;
    const startMin = Math.round(Date.parse(draft.start) / MINUTE);
    if (!rules.enabled)
      out.push({
        kind: "public_rules",
        severity: "block",
        message: `${label} can't be booked in the app`,
      });
    else {
      if (minutes % rules.slotMinutes || startMin % rules.slotMinutes)
        out.push({
          kind: "public_rules",
          severity: "block",
          message: `Bookings run in ${rules.slotMinutes}-minute slots`,
        });
      if (minutes < rules.minMinutes || minutes > rules.maxMinutes)
        out.push({
          kind: "public_rules",
          severity: "block",
          message: `Book between ${rules.minMinutes} and ${rules.maxMinutes} minutes`,
        });
      if (ctx.now && Date.parse(draft.start) - ctx.now.getTime() > rules.horizonDays * 86_400_000)
        out.push({
          kind: "public_rules",
          severity: "block",
          message: `Book up to ${rules.horizonDays} days ahead`,
        });
    }
  }

  // Space: the scheduling engine, with sessions + other bookings on the calendar.
  const others = facilityScheduleSlots(
    ctx.bookings.filter((b) => b.id !== draft.id),
    [], // blocks are reported above with their reason
  );
  const self: ScheduleSlot = {
    id: draft.id ?? "fbk_draft",
    title: draft.title,
    teamId: `tea_fbk_${(draft.id ?? "fbk_draft").slice(4)}` as Id<"team">,
    start: new Date(draft.start).toISOString(),
    end: new Date(draft.end).toISOString(),
    resourceIds: [res.id],
    coachStaffIds: [],
  };
  const conflicts: Conflict[] = detectConflicts(self, {
    slots: [...ctx.sessions, ...others.slots],
    resources: ctx.resources,
    rosters: {
      ...ctx.rosters,
      ...others.rosters,
      [self.teamId]: Array.from(
        { length: Math.max(0, draft.headcount) },
        (_, i) => `ath_draft_${i}` as Id<"athlete">,
      ),
    },
    timeZone: tz,
  });
  for (const c of conflicts)
    out.push({
      kind: c.kind,
      severity: c.severity,
      message: c.message,
      ...(c.withSlotId ? { withId: c.withSlotId } : {}),
    });

  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "block" ? -1 : 1));
}

export interface BookingCheck {
  issues: BookingIssue[];
  blocked: boolean;
  needsAcknowledgement: boolean;
  reason: string | null;
}

export function summarizeBookingIssues(issues: BookingIssue[]): BookingCheck {
  const blocked = issues.some((i) => i.severity === "block");
  return {
    issues,
    blocked,
    needsAcknowledgement: !blocked && issues.length > 0,
    reason: issues[0]?.message ?? null,
  };
}

/** Free start times on one local day for a public booking of `minutes` (for the app's slot picker). */
export function freeStarts(
  resourceId: Id<"resource">,
  dayStart: Iso,
  dayEnd: Iso,
  minutes: number,
  ctx: FacilityCheckContext,
): Iso[] {
  const rules = publicRulesOf(resourceId, ctx.profiles);
  const out: Iso[] = [];
  const step = rules.slotMinutes * MINUTE;
  const first = Math.ceil(Date.parse(dayStart) / step) * step;
  for (let t = first; t + minutes * MINUTE <= Date.parse(dayEnd); t += step) {
    const start = new Date(t).toISOString();
    const end = new Date(t + minutes * MINUTE).toISOString();
    const issues = checkBooking(
      { resourceId, start, end, headcount: 1, title: "Availability" },
      { ...ctx, publicBooking: true },
    );
    if (!issues.some((i) => i.severity === "block")) out.push(start);
  }
  return out;
}

/** Whether a family may still cancel their own booking. */
export function familyMayCancel(
  b: Pick<FacilityBooking, "start" | "status">,
  rules: { cancelHours: number },
  now: Date,
): boolean {
  if (b.status === "cancelled") return false;
  return Date.parse(b.start) - now.getTime() >= rules.cancelHours * 3_600_000;
}
