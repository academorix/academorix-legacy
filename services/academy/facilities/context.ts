import {
  blocksAffecting,
  checkBooking,
  DEFAULT_PUBLIC_RULES,
  describeResource,
  effectiveHours,
  effectivePricing,
  familyMayCancel,
  isFacility,
  publicRulesOf,
  quoteFacility,
  resourceAncestors,
  summarizeBookingIssues,
  type BookingCheck,
  type CalendarBreak,
  type FacilityBlock,
  type FacilityBlockKind,
  type FacilityBooking,
  type FacilityBookingKind,
  type FacilityCheckContext,
  type FacilityPricing,
  type FacilityProfile,
  type FacilityQuote,
  type Id,
  type ScheduleSlot,
  type SchedulingResource,
  type WeeklyHours,
  parseId,
  parseIsoDateTime,
  requireMaxLength,
} from "@academorix/domain";
import { resolvePermissions } from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";
import { config, scheduling } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { can, toIamGrants } from "../../lib/authz";
import { coded } from "../../lib/errors";
import {
  BlockRow,
  BookingRow,
  ProfileRow,
  type Block,
  type Booking,
  type Profile,
} from "./entities";
import { facilityOccupancyChanged } from "./events";
import { readFacilitySettings } from "./settings";
import type {
  BookingCheckWire,
  BookingDraftWire,
  BlockWire,
  BookingViewWire,
  CustomerInput,
  DepositWire,
  FacilityViewWire,
  IntervalWire,
  PricingWire,
} from "./wire";

/*
 * Facilities & bookings (M11), ported from the fixture adapter. Resources and sessions are
 * scheduling's (read through its internal `occupancy`); profiles, blocks and bookings live
 * here. Every booking is checked by the same conflict engine sessions use, and every change
 * is published (`facility-occupancy-changed`) so scheduling sees it in return.
 *
 * This file holds what the handlers share: the context a check needs, the views, the booking
 * preview and the occupancy publish. The endpoints are in api.ts (generated from
 * service.declaration.ts) and in bookings.ts, blocks.ts, series.ts and venues.ts (by hand).
 */

export const DAY = 86_400_000;

/** Shape-check a booking draft before any query; throws `InvalidInputError` (-> invalid_argument). */
export function checkDraftShape(d: BookingDraftWire) {
  parseId("resource", d.resourceId);
  requireMaxLength(d.kind, 16, "kind");
  requireMaxLength(d.title, 120, "title");
  parseIsoDateTime(d.start, "start");
  parseIsoDateTime(d.end, "end");
}

// --- context ----------------------------------------------------------------------------------

export interface Ctx {
  resources: (SchedulingResource & { scopePath: string })[];
  sessions: ScheduleSlot[];
  rosters: Record<string, Id<"athlete">[]>;
  timeZone: string;
  breaks: CalendarBreak[];
  profiles: FacilityProfile[];
  profileRows: Profile[];
  blocks: FacilityBlock[];
  blockRows: Block[];
  bookings: FacilityBooking[];
  bookingRows: Booking[];
  currency: string;
  publicBookingEnabled: boolean;
  /** Capability `facilities.hireDeposits`: with it off no hire carries a deposit. */
  depositsOn: boolean;
}

export function profileOf(p: Profile): FacilityProfile {
  return {
    resourceId: p.resourceId as Id<"resource">,
    openingHours: (p.openingHours ?? null) as WeeklyHours | null,
    pricing: (p.pricing ?? null) as FacilityPricing | null,
    publicBooking: p.publicBooking,
    notes: p.notes ?? null,
    version: p.version,
  };
}

export function blockOf(b: Block): FacilityBlock {
  return {
    id: b.id as Id<"facilityBlock">,
    resourceId: b.resourceId as Id<"resource">,
    kind: b.kind as FacilityBlockKind,
    reason: b.reason,
    start: b.startsAt.toISOString(),
    end: b.endsAt.toISOString(),
    createdByUserId: b.createdBy as Id<"user">,
    createdAt: b.createdAt.toISOString(),
  };
}

export function bookingOf(b: Booking): FacilityBooking {
  const customer: FacilityBooking["customer"] =
    b.customerKind === "member"
      ? { kind: "member", userId: b.customerUserId as Id<"user">, name: b.customerName }
      : b.customerKind === "external"
        ? {
            kind: "external",
            name: b.customerName,
            email: b.customerEmail ?? null,
            phone: b.customerPhone ?? null,
          }
        : { kind: "internal", label: b.customerName };
  return {
    id: b.id as Id<"facilityBooking">,
    resourceId: b.resourceId as Id<"resource">,
    kind: b.kind as FacilityBookingKind,
    status: b.status as FacilityBooking["status"],
    title: b.title,
    start: b.startsAt.toISOString(),
    end: b.endsAt.toISOString(),
    headcount: b.headcount,
    customer,
    quote: (b.quote ?? null) as FacilityQuote | null,
    orderId: b.orderId ?? null,
    source: b.source as FacilityBooking["source"],
    createdByUserId: b.createdBy as Id<"user">,
    createdAt: b.createdAt.toISOString(),
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    cancelReason: b.cancelReason ?? null,
    version: b.version,
  };
}

/**
 * Everything a check needs around [from, to): scheduling's resources + sessions, and this
 * service's profiles, live blocks and live bookings — for the whole tenant (a clash with a
 * space the caller can't see still blocks).
 */
export async function loadCtx(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  from: Date,
  to: Date,
): Promise<Ctx> {
  const occ = await scheduling.occupancy({
    from: new Date(from.getTime() - DAY).toISOString(),
    to: new Date(to.getTime() + DAY).toISOString(),
  });
  const [profileRows, blockRows, bookingRows, settings] = await Promise.all([
    em.find(ProfileRow, {}),
    em.find(BlockRow, { removedAt: null, endsAt: { $gt: new Date(from.getTime() - DAY) } }),
    em.find(BookingRow, {
      status: { $ne: "cancelled" },
      startsAt: { $lt: new Date(to.getTime() + DAY) },
      endsAt: { $gt: new Date(from.getTime() - DAY) },
    }),
    readFacilitySettings(em, a.tenantID),
  ]);
  // Deposits move money: off unless the capability is on for this academy (fails closed).
  const depositsOn = await config
    .capabilityFlag({ key: "facilities.hireDeposits" })
    .then((f) => f.on)
    .catch(() => false);
  const rosters: Record<string, Id<"athlete">[]> = {};
  for (const s of occ.sessions)
    rosters[s.teamId] ??= Array.from(
      { length: s.rosterSize },
      (_, i) => `ath_${s.teamId}_${i}` as Id<"athlete">,
    );
  return {
    resources: occ.resources.map((r) => ({
      ...r,
      id: r.id as Id<"resource">,
      kind: r.kind as SchedulingResource["kind"],
      branchScopeId: r.branchScopeId as Id<"scope">,
      parentId: (r.parentId ?? null) as Id<"resource"> | null,
      staffId: (r.staffId ?? null) as Id<"staff"> | null,
      sportKeys: r.sportKeys as SchedulingResource["sportKeys"],
    })),
    sessions: occ.sessions.map((s) => ({
      id: s.id,
      title: s.title,
      teamId: s.teamId as Id<"team">,
      start: s.start,
      end: s.end,
      resourceIds: s.resourceIds as Id<"resource">[],
      coachStaffIds: s.coachStaffIds as Id<"staff">[],
      status: s.status as ScheduleSlot["status"],
    })),
    rosters,
    timeZone: occ.timeZone,
    breaks: occ.breaks as CalendarBreak[],
    profiles: profileRows.map(profileOf),
    profileRows,
    blocks: blockRows.map(blockOf),
    blockRows,
    bookings: bookingRows.map(bookingOf),
    bookingRows,
    currency: settings.currency,
    publicBookingEnabled: settings.publicBookingEnabled,
    depositsOn,
  };
}

export const checkCtx = (c: Ctx, publicBooking = false): FacilityCheckContext => ({
  resources: c.resources,
  profiles: c.profiles,
  blocks: c.blocks,
  bookings: c.bookings,
  sessions: c.sessions,
  rosters: c.rosters,
  timeZone: c.timeZone,
  breaks: c.breaks,
  now: new Date(),
  publicBooking,
});

export function facilityOr404(c: Ctx, id: string) {
  const r = c.resources.find((x) => x.id === id);
  if (!r || !isFacility(r))
    throw coded.notFound("facilities_facility_not_found", "facility not found");
  return r;
}

export const depthOf = (c: Ctx, r: SchedulingResource) =>
  resourceAncestors(r.id, c.resources).length;
export const labelOf = (c: Ctx, r: SchedulingResource) => describeResource(r, c.resources);
export function branchNameOf(c: Ctx, r: SchedulingResource) {
  const top = [r.id, ...resourceAncestors(r.id, c.resources)].at(-1);
  return c.resources.find((x) => x.id === top)?.name ?? "";
}

export function blockWire(b: FacilityBlock): BlockWire {
  return { ...b };
}

export function facilityView(c: Ctx, r: SchedulingResource): FacilityViewWire {
  const own = c.profiles.find((p) => p.resourceId === r.id);
  const hours = effectiveHours(r.id, c.resources, c.profiles);
  const pricing = effectivePricing(r.id, c.resources, c.profiles);
  const now = new Date().toISOString();
  const far = new Date(Date.now() + 3650 * DAY).toISOString();
  return {
    resource: {
      id: r.id,
      kind: r.kind,
      name: r.name,
      branchScopeId: r.branchScopeId,
      parentId: r.parentId,
      capacity: r.capacity,
      shared: r.shared,
      staffId: r.staffId,
      sportKeys: [...r.sportKeys],
      order: r.order,
    },
    label: labelOf(c, r),
    branchName: branchNameOf(c, r),
    timeZone: c.timeZone,
    depth: depthOf(c, r),
    childIds: c.resources.filter((x) => x.parentId === r.id).map((x) => x.id),
    profile: {
      resourceId: r.id,
      openingHours: (own?.openingHours ?? null) as IntervalWire[][] | null,
      pricing: (own?.pricing ?? null) as PricingWire | null,
      publicBooking: own?.publicBooking ?? DEFAULT_PUBLIC_RULES,
      notes: own?.notes ?? null,
      version: own?.version ?? 0,
    },
    hours: hours.hours as IntervalWire[][],
    hoursFrom: hours.from,
    pricing: pricing.pricing as PricingWire | null,
    pricingFrom: pricing.from,
    blocks: blocksAffecting(r.id, now, far, c.blocks, c.resources).map(blockWire),
    upcomingBookings: c.bookings.filter((b) => b.resourceId === r.id && b.end > now).length,
  };
}

/** The deposit a booking carries, as the caller sees it (null = none). */
export function depositWire(c: Ctx, row: Booking, a: AuthData): DepositWire | null {
  if (!row.depositMinor || row.depositStatus === "none") return null;
  return {
    amountMinor: row.depositMinor,
    currency: row.quote?.currency ?? c.currency,
    status: row.depositStatus,
    settledAt: row.depositSettledAt?.toISOString() ?? null,
    note: row.depositNote ?? null,
    canSettle: row.depositStatus === "held" && can(a, "facilities.manage", row.scopePath),
  };
}

export function bookingView(c: Ctx, row: Booking, a: AuthData): BookingViewWire {
  const b = bookingOf(row);
  const r = c.resources.find((x) => x.id === b.resourceId);
  const mine = b.customer.kind === "member" && b.customer.userId === a.userID;
  const rules = publicRulesOf(b.resourceId, c.profiles);
  const customer: BookingViewWire["customer"] = { ...b.customer };
  return {
    ...b,
    customer,
    quote: b.quote ? { ...b.quote, lines: b.quote.lines.map((l) => ({ ...l })) } : null,
    label: r ? labelOf(c, r) : "Facility",
    branchName: r ? branchNameOf(c, r) : "",
    timeZone: c.timeZone,
    orderNumber: row.orderNumber ?? null,
    canCancel:
      b.status !== "cancelled" &&
      (can(a, "facilities.book", row.scopePath) || (mine && familyMayCancel(b, rules, new Date()))),
    seriesId: row.seriesId ?? null,
    deposit: depositWire(c, row, a),
  };
}

export function checkWire(check: BookingCheck): BookingCheckWire {
  return {
    issues: check.issues.map((i) => ({ ...i })),
    blocked: check.blocked,
    needsAcknowledgement: check.needsAcknowledgement,
    reason: check.reason,
  };
}

export async function publishOccupancy(
  a: AuthData & { tenantID: string },
  rows: (Booking | Block)[],
) {
  for (const row of rows) {
    const isBooking = "headcount" in row;
    await facilityOccupancyChanged.publish({
      version: 1,
      tenantId: a.tenantID,
      id: row.id,
      kind: isBooking ? "booking" : "block",
      resourceId: row.resourceId,
      title: isBooking
        ? `${(row as Booking).kind === "hold" ? "Hold" : "Hire"} — ${(row as Booking).title}`
        : `${(row as Block).kind === "maintenance" ? "Maintenance" : "Blackout"} — ${(row as Block).reason}`,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      headcount: isBooking ? (row as Booking).headcount : 0,
      live: isBooking ? (row as Booking).status !== "cancelled" : !(row as Block).removedAt,
      occurredAt: new Date().toISOString(),
    });
  }
}

export async function lock(em: EntityManager, tenantId: string) {
  await em.execute("select pg_advisory_xact_lock(hashtext(?))", [`facilities:${tenantId}`]);
}

export function preview(c: Ctx, d: BookingDraftWire, publicBooking = false) {
  const r = facilityOr404(c, d.resourceId);
  const issues = checkBooking(
    {
      resourceId: r.id,
      start: d.start,
      end: d.end,
      headcount: d.headcount,
      title: d.title || "Booking",
    },
    checkCtx(c, publicBooking),
  );
  const pricing = effectivePricing(r.id, c.resources, c.profiles).pricing;
  const quote =
    d.kind === "hire" && pricing && d.start < d.end
      ? quoteFacility(pricing, d.start, d.end, c.timeZone)
      : null;
  // A hire of a priced space carries the space's refundable deposit (row 2.34).
  const depositMinor =
    c.depositsOn && d.kind === "hire" && quote ? (pricing?.depositMinor ?? 0) : 0;
  return { r, check: summarizeBookingIssues(issues), quote, depositMinor };
}

export function resolveCustomer(input: CustomerInput, a: AuthData, source: "console" | "family") {
  if (input.kind === "internal")
    return {
      kind: "internal",
      userId: null,
      name: input.label?.trim() || "Academy",
      email: null,
      phone: null,
    };
  if (input.kind === "member") {
    if (!input.userId) throw coded.invalidArgument("facilities_choose_member", "choose a member");
    if (source === "family" && input.userId !== a.userID)
      throw coded.permissionDenied("facilities_you_book_for_yourself", "you book for yourself");
    return {
      kind: "member",
      userId: input.userId,
      name: input.name?.trim() || (input.userId === a.userID ? a.displayName : "Member"),
      email: null,
      phone: null,
    };
  }
  if (input.kind === "external") {
    const name = input.name?.trim();
    if (!name) throw coded.invalidArgument("facilities_give_hirer_s_name", "give the hirer's name");
    return {
      kind: "external",
      userId: null,
      name,
      email: input.email?.trim() || null,
      phone: input.phone?.trim() || null,
    };
  }
  throw coded.invalidArgument(
    "facilities_customer_kind_is_internal_member_external",
    "customer kind is internal | member | external",
  );
}

export const isMember = (a: AuthData) =>
  resolvePermissions(toIamGrants(a), null).has("facilities.book_public");

export function requireMember(a: AuthData) {
  if (!isMember(a))
    throw coded.permissionDenied(
      "facilities_only_academy_families_can_book",
      "only academy families can book",
    );
}
