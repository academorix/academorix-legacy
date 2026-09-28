/**
 * The fixture adapter's Facilities module (M11): hours, pricing, sub-divisions,
 * blackouts and maintenance on top of scheduling's resources; internal holds and
 * hires checked against the scheduling conflict engine; member hires billed through
 * a commerce order; a utilisation report; public booking for families.
 *
 * It shares scheduling's `resources` array (a sub-division shows up on the schedule
 * board too) and hands scheduling its bookings + blocks (`scheduleSlots`) so a
 * session can't be dropped onto a hired or closed space.
 */
import {
  blackoutSpan,
  blocksAffecting,
  checkBooking,
  DEFAULT_OPENING_HOURS,
  DEFAULT_PUBLIC_RULES,
  describeResource,
  effectiveHours,
  effectivePricing,
  facilityScheduleSlots,
  familyMayCancel,
  formatRange,
  freeStarts,
  initialBookingStatus,
  isFacility,
  isLiveBooking,
  localDateOf,
  openSpansOn,
  planSubdivision,
  publicRulesOf,
  quoteFacility,
  resourceAncestors,
  resourcesOverlap,
  summarizeBookingIssues,
  utilisationReport,
  utilisationTotals,
  validateBlock,
  validateProfile,
  zonedWallToUtc,
  addDays,
  type BookingCustomer,
  type CalendarBreak,
  type FacilityBlock,
  type FacilityBooking,
  type FacilityPricing,
  type FacilityProfile,
  type Id,
  type Order,
  type Role,
  type ScheduledEvent,
  type ScheduleSlot,
  type SchedulingResource,
  type User,
} from "@academorix/domain";
import { roleCan } from "@academorix/iam";

import type { OrderDraft } from "../commerce";
import { ApiError } from "../errors";
import type {
  FacilitiesApi,
  FacilityBookingDraft,
  FacilityBookingView,
  FacilityDay,
  FacilitySettings,
  FacilityView,
  OccupancyItem,
  PublicFacilityView,
} from "../facilities";
import { auditSnapshot, type RecordAudit } from "./audit";
import type { World } from "./world";

export interface FacilitiesModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit: RecordAudit;
  /** Scheduling's shared state: the resource array (mutated here) and session metadata. */
  schedule: {
    resources: SchedulingResource[];
    meta: ReadonlyMap<
      string,
      { resourceIds: readonly Id<"resource">[]; coachStaffIds: readonly Id<"staff">[] }
    >;
    calendar: { breaks: readonly CalendarBreak[] } | null;
  };
  rosterIds: (teamId: string) => string[];
  childIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  userName: (id: string) => string;
  commerce: {
    placeOrder: (d: OrderDraft & { submit: boolean }, actor: Id<"user">) => Order;
    cancelUnpaidOrder: (orderId: string, actor: Id<"user">, note: string) => Order | null;
    orderOf: (orderId: string) => Order | undefined;
  };
}

type FacilitiesMethods = Pick<FacilitiesApi, keyof FacilitiesApi>;

const DAY = 86_400_000;
const DEFAULT_TZ = "Asia/Dubai";

export function facilitiesModule(ctx: FacilitiesModuleContext) {
  const { world, now, currentUser, run, idempotent, recordAudit } = ctx;
  const resources = ctx.schedule.resources;

  // --- branch helpers -------------------------------------------------------------------------
  const branchOf = (scopeId: string) => world.branches.find((b) => b.scopeId === scopeId);
  const regionOf = (scopeId: string) =>
    world.regions.find((r) => r.id === branchOf(scopeId)?.regionId);
  const tzOf = (scopeId: string) => regionOf(scopeId)?.timezone ?? DEFAULT_TZ;
  const currencyOf = (scopeId: string) => regionOf(scopeId)?.currency ?? "AED";
  const branchName = (scopeId: string) => branchOf(scopeId)?.name ?? "Branch";
  const scopePathOf = (scopeId: string) => world.scopes.find((s) => s.id === scopeId)?.path;

  // --- state ------------------------------------------------------------------------------------
  const settings: FacilitySettings = { publicBookingEnabled: true };
  const profiles: FacilityProfile[] = [];
  const blocks: FacilityBlock[] = [];
  const bookings: FacilityBooking[] = [];
  let seq = 0;
  const nid = <K extends "facilityBooking" | "facilityBlock">(prefix: "fbk" | "fbl") =>
    `${prefix}_${(++seq).toString(36).padStart(4, "0")}` as Id<K>;

  const resourceOr404 = (id: string): SchedulingResource => {
    const r = resources.find((x) => x.id === id);
    if (!r || !isFacility(r)) throw new ApiError("not_found", "Facility not found");
    return r;
  };
  const profileOf = (id: Id<"resource">): FacilityProfile => {
    let p = profiles.find((x) => x.resourceId === id);
    if (!p) {
      p = {
        resourceId: id,
        openingHours: null,
        pricing: null,
        publicBooking: DEFAULT_PUBLIC_RULES,
        notes: null,
        version: 1,
      };
      profiles.push(p);
    }
    return p;
  };

  // --- seed -------------------------------------------------------------------------------------
  {
    const price = (scopeId: string, hourly: number, peak: number | null): FacilityPricing => ({
      currency: currencyOf(scopeId),
      hourlyMinor: hourly,
      peakHourlyMinor: peak,
      peak: peak === null ? [] : [{ weekdays: [0, 1, 2, 3, 4], from: "17:00", to: "21:00" }],
    });
    for (const b of world.branches) {
      const venue = resources.find((r) => r.branchScopeId === b.scopeId && r.kind === "venue");
      if (!venue) continue;
      // Venue hours: 06:00–22:00, Friday afternoons only (all children inherit).
      Object.assign(profileOf(venue.id), {
        openingHours: DEFAULT_OPENING_HOURS.map((d, i) =>
          i === 5 ? [{ open: "14:00", close: "22:00" }] : d,
        ),
        notes: "Floodlit outdoor pitches, changing rooms on the ground floor.",
      });
      for (const r of resources.filter(
        (x) => x.branchScopeId === b.scopeId && x.parentId === venue.id,
      )) {
        if (r.kind === "pitch") {
          Object.assign(profileOf(r.id), {
            pricing: price(b.scopeId, 35_000, 50_000),
            publicBooking: { ...DEFAULT_PUBLIC_RULES, enabled: r.name === "Pitch 3" },
          });
        }
        if (r.kind === "court")
          Object.assign(profileOf(r.id), {
            pricing: price(b.scopeId, 12_000, 18_000),
            publicBooking: {
              ...DEFAULT_PUBLIC_RULES,
              enabled: true,
              minMinutes: 60,
              maxMinutes: 120,
            },
          });
        if (r.kind === "pool")
          Object.assign(profileOf(r.id), { pricing: price(b.scopeId, 60_000, null) });
      }
      for (const lane of resources.filter(
        (x) => x.branchScopeId === b.scopeId && x.kind === "lane",
      ))
        Object.assign(profileOf(lane.id), {
          pricing: price(b.scopeId, 8_000, 12_000),
          publicBooking: {
            ...DEFAULT_PUBLIC_RULES,
            enabled: lane.name === "Lane 4",
            minMinutes: 30,
            maxMinutes: 60,
            slotMinutes: 30,
          },
        });
    }
    // Downtown: a sports hall with two badminton / futsal courts, and Pitch 1 split in half.
    const downtown = world.branches.find((b) => b.sports.includes("football"));
    const dtVenue =
      downtown && resources.find((r) => r.branchScopeId === downtown.scopeId && r.kind === "venue");
    if (downtown && dtVenue) {
      const hallId = `res_${downtown.scopeId.slice(4)}_hall` as Id<"resource">;
      resources.push({
        id: hallId,
        kind: "hall",
        name: "Sports hall",
        branchScopeId: downtown.scopeId,
        parentId: dtVenue.id,
        capacity: 40,
        shared: false,
        staffId: null,
        sportKeys: ["football", "tennis"],
        order: resources.length,
      });
      Object.assign(profileOf(hallId), { pricing: price(downtown.scopeId, 25_000, 35_000) });
      for (const [i, name] of ["Court A", "Court B"].entries())
        resources.push({
          id: `${hallId}_${"ab"[i]}` as Id<"resource">,
          kind: "court",
          name,
          branchScopeId: downtown.scopeId,
          parentId: hallId,
          capacity: 20,
          shared: false,
          staffId: null,
          sportKeys: ["football", "tennis"],
          order: resources.length,
        });
      const pitch1 = resources.find(
        (r) => r.branchScopeId === downtown.scopeId && r.name === "Pitch 1",
      );
      if (pitch1)
        for (const [i, name] of ["Half A", "Half B"].entries())
          resources.push({
            id: `${pitch1.id}_h${"ab"[i]}` as Id<"resource">,
            kind: "pitch",
            name,
            branchScopeId: downtown.scopeId,
            parentId: pitch1.id,
            capacity: 12,
            shared: false,
            staffId: null,
            sportKeys: ["football"],
            order: resources.length,
          });
    }
  }

  // --- the calendar the engine sees -------------------------------------------------------------
  const sessionSlots = (): ScheduleSlot[] =>
    world.events.map((e: ScheduledEvent) => {
      const m = ctx.schedule.meta.get(e.id);
      return {
        id: e.id,
        title: e.title,
        teamId: e.teamId,
        start: e.startsAt,
        end: e.endsAt,
        resourceIds: m?.resourceIds ?? [],
        coachStaffIds: m?.coachStaffIds ?? [],
        status: e.status,
      };
    });
  const rosters = () =>
    Object.fromEntries(world.teams.map((t) => [t.id, ctx.rosterIds(t.id) as Id<"athlete">[]]));
  const checkCtx = (scopeId: string, withNow = true) => ({
    resources,
    profiles,
    blocks,
    bookings,
    sessions: sessionSlots(),
    rosters: rosters(),
    timeZone: tzOf(scopeId),
    breaks: ctx.schedule.calendar?.breaks ?? [],
    ...(withNow ? { now: now() } : {}),
  });

  /** Pending member hires whose order was paid become confirmed (read-time sync). */
  const syncPayments = () => {
    for (const b of bookings)
      if (b.status === "pending_payment" && b.orderId) {
        const o = ctx.commerce.orderOf(b.orderId);
        if (o && ["paid", "fulfilled", "completed"].includes(o.status)) {
          b.status = "confirmed";
          b.version += 1;
        } else if (o?.status === "cancelled") {
          b.status = "cancelled";
          b.cancelledAt = now().toISOString();
          b.cancelReason = "Order cancelled";
          b.version += 1;
        }
      }
  };

  // --- permissions -----------------------------------------------------------------------------
  const roleOf = (u: User): Role | null => world.consoleRoles.get(u.id) ?? null;
  const can = (u: User, p: Parameters<typeof roleCan>[1]) => roleCan(roleOf(u), p);
  const need = (u: User, p: Parameters<typeof roleCan>[1], what: string) => {
    if (!roleOf(u)) throw new ApiError("permission_denied", "This account has no console access");
    if (!can(u, p)) throw new ApiError("permission_denied", `Your role can't ${what}`);
  };
  const isMember = (u: User) => ctx.childIds(u).size > 0 || ctx.selfAthleteId(u) !== null;

  // --- views -----------------------------------------------------------------------------------
  const depthOf = (r: SchedulingResource) => resourceAncestors(r.id, resources).length;
  const labelOf = (r: SchedulingResource) =>
    r.kind === "venue" ? r.name : describeResource(r, resources);

  function facilityView(r: SchedulingResource): FacilityView {
    const hours = effectiveHours(r.id, resources, profiles);
    const pricing = effectivePricing(r.id, resources, profiles);
    const nowIso = now().toISOString();
    return {
      resource: r,
      label: labelOf(r),
      branchName: branchName(r.branchScopeId),
      timeZone: tzOf(r.branchScopeId),
      depth: depthOf(r),
      childIds: resources.filter((x) => x.parentId === r.id).map((x) => x.id),
      profile: profileOf(r.id),
      hours: hours.hours,
      hoursFrom: hours.from,
      pricing: pricing.pricing,
      pricingFrom: pricing.from,
      blocks: blocks
        .filter((b) => b.end > nowIso && resourcesOverlap(b.resourceId, r.id, resources))
        .sort((a, b) => a.start.localeCompare(b.start)),
      upcomingBookings: bookings.filter(
        (b) => b.resourceId === r.id && isLiveBooking(b) && b.end > nowIso,
      ).length,
    };
  }

  /** Branch order, then venue → children depth-first. */
  const orderedFacilities = (branchScopeId?: string) => {
    const out: SchedulingResource[] = [];
    const walk = (parentId: string | null, scopeId: string) => {
      for (const r of resources
        .filter((x) => isFacility(x) && x.parentId === parentId && x.branchScopeId === scopeId)
        .sort((a, b) => a.order - b.order)) {
        out.push(r);
        walk(r.id, scopeId);
      }
    };
    for (const b of world.branches)
      if (!branchScopeId || b.scopeId === branchScopeId) walk(null, b.scopeId);
    return out;
  };

  function bookingView(b: FacilityBooking, u: User): FacilityBookingView {
    const r = resources.find((x) => x.id === b.resourceId)!;
    const order = b.orderId ? ctx.commerce.orderOf(b.orderId) : undefined;
    const staff = can(u, "facilities.book");
    const own = b.customer.kind === "member" && b.customer.userId === u.id;
    return {
      ...b,
      label: labelOf(r),
      branchName: branchName(r.branchScopeId),
      timeZone: tzOf(r.branchScopeId),
      orderNumber: order?.number ?? null,
      canCancel:
        b.status !== "cancelled" &&
        b.end > now().toISOString() &&
        (staff || (own && familyMayCancel(b, publicRulesOf(r.id, profiles), now()))),
    };
  }

  // --- booking core ------------------------------------------------------------------------------
  function resolveCustomer(input: FacilityBookingDraft["customer"], u: User): BookingCustomer {
    if (input.kind === "internal")
      return { kind: "internal", label: input.label?.trim() || "Academy use" };
    if (input.kind === "member") {
      const m = world.users.find((x) => x.id === input.userId);
      if (!m)
        throw new ApiError("invalid_argument", "Unknown member", [
          { field: "customer", message: "Choose a member" },
        ]);
      return { kind: "member", userId: m.id, name: `${m.firstName} ${m.lastName}` };
    }
    const name = input.name.trim();
    if (!name)
      throw new ApiError("invalid_argument", "Give the hirer's name", [
        { field: "customer.name", message: "Required" },
      ]);
    void u;
    return {
      kind: "external",
      name,
      email: input.email?.trim() || null,
      phone: input.phone?.trim() || null,
    };
  }

  function preview(d: FacilityBookingDraft, publicBooking = false) {
    const r = resourceOr404(d.resourceId);
    const issues = checkBooking(
      {
        resourceId: r.id,
        start: d.start,
        end: d.end,
        headcount: d.headcount,
        title: d.title || "Booking",
      },
      { ...checkCtx(r.branchScopeId), publicBooking },
    );
    const pricing = effectivePricing(r.id, resources, profiles).pricing;
    const quote =
      d.kind === "hire" && pricing && d.start < d.end
        ? quoteFacility(pricing, d.start, d.end, tzOf(r.branchScopeId))
        : null;
    return { r, check: summarizeBookingIssues(issues), quote };
  }

  function createBooking(
    d: FacilityBookingDraft,
    u: User,
    opts: { acknowledgeWarnings: boolean; source: "console" | "family"; idempotencyKey: string },
  ): FacilityBooking {
    const title = d.title.trim();
    if (!title)
      throw new ApiError("invalid_argument", "Give the booking a title", [
        { field: "title", message: "Required" },
      ]);
    if (title.length > 120)
      throw new ApiError("invalid_argument", "Keep the title under 120 characters");
    const customer = resolveCustomer(d.customer, u);
    if (d.kind === "hold" && customer.kind !== "internal")
      throw new ApiError("invalid_argument", "A hold is for academy use — hire it out instead");
    if (d.kind === "hire" && customer.kind === "internal")
      throw new ApiError(
        "invalid_argument",
        "A hire needs a hirer (a member or an external customer)",
      );
    const p = preview({ ...d, title }, opts.source === "family");
    if (p.check.blocked)
      throw new ApiError(
        "failed_precondition",
        p.check.reason ?? "This space can't be booked then",
      );
    if (p.check.needsAcknowledgement && !opts.acknowledgeWarnings)
      throw new ApiError("failed_precondition", `Confirm to book anyway: ${p.check.reason}`);
    if (d.kind === "hire" && !p.quote && opts.source === "family")
      throw new ApiError("failed_precondition", "This space has no price yet");

    const at = now().toISOString();
    const id = nid<"facilityBooking">("fbk");
    let orderId: string | null = null;
    if (d.kind === "hire" && customer.kind === "member" && p.quote && p.quote.totalMinor > 0) {
      const tz = tzOf(p.r.branchScopeId);
      const order = ctx.commerce.placeOrder(
        {
          payerUserId: customer.userId,
          scopeId: p.r.branchScopeId,
          lines: [
            {
              productId: null,
              kind: "event",
              description: `${labelOf(p.r)} hire · ${localDateOf(d.start, tz)} ${formatRange(d.start, d.end, tz)}`,
              unitMinor: p.quote.totalMinor,
              quantity: 1,
            },
          ],
          note: `Facility booking ${id}`,
          submit: true,
        },
        u.id,
      );
      orderId = order.id;
    }
    const b: FacilityBooking = {
      id,
      resourceId: p.r.id,
      kind: d.kind,
      status: initialBookingStatus(d.kind, orderId !== null),
      title,
      start: new Date(d.start).toISOString(),
      end: new Date(d.end).toISOString(),
      headcount: d.headcount,
      customer,
      quote: p.quote,
      orderId,
      source: opts.source,
      createdByUserId: u.id,
      createdAt: at,
      cancelledAt: null,
      cancelReason: null,
      version: 1,
    };
    bookings.push(b);
    recordAudit({
      action: "facility_booking.created",
      target: { type: "facility_booking", id: b.id, label: `${labelOf(p.r)} · ${title}` },
      after: auditSnapshot(b),
      idempotencyKey: opts.idempotencyKey,
      scopePath: scopePathOf(p.r.branchScopeId),
    });
    return b;
  }

  function cancelBooking(b: FacilityBooking, u: User, reason: string, key: string) {
    if (b.status === "cancelled") return b;
    const before = auditSnapshot(b);
    if (b.orderId) {
      const o = ctx.commerce.orderOf(b.orderId);
      if (o && !["pending_payment", "draft", "cancelled"].includes(o.status))
        throw new ApiError(
          "failed_precondition",
          `${o.number} is paid — refund it from the order, then cancel the booking`,
        );
      ctx.commerce.cancelUnpaidOrder(b.orderId, u.id, `Facility booking cancelled: ${reason}`);
    }
    b.status = "cancelled";
    b.cancelledAt = now().toISOString();
    b.cancelReason = reason;
    b.version += 1;
    const r = resources.find((x) => x.id === b.resourceId);
    recordAudit({
      action: "facility_booking.cancelled",
      target: {
        type: "facility_booking",
        id: b.id,
        label: `${r ? labelOf(r) : "Facility"} · ${b.title}`,
      },
      before,
      after: auditSnapshot(b),
      reason,
      idempotencyKey: key,
      scopePath: r ? scopePathOf(r.branchScopeId) : undefined,
    });
    return b;
  }

  // --- seed bookings + blocks (relative to the world's clock) ---------------------------------------
  {
    const reem = world.users.find((x) => x.id === "usr_reem");
    const sara = world.users.find((x) => x.id === "usr_sara");
    const downtown = world.branches.find((b) => b.sports.includes("football"));
    if (reem && downtown) {
      const tz = tzOf(downtown.scopeId);
      const day = (d: number) => localDateOf(new Date(world.now.getTime() + d * DAY), tz);
      const at = (d: number, hhmm: string) => zonedWallToUtc(`${day(d)}T${hhmm}`, tz).toISOString();
      const id = (suffix: string) =>
        resources.find((r) => r.id.endsWith(suffix) && r.branchScopeId === downtown.scopeId)?.id;
      const add = (
        d: FacilityBookingDraft,
        by: User,
        source: "console" | "family" = "console",
      ): FacilityBooking | null => {
        try {
          return createBooking(d, by, {
            acknowledgeWarnings: true,
            source,
            idempotencyKey: `seed-${d.title}`,
          });
        } catch {
          return null; // a seeded slot that happens to clash with the generated plan is skipped
        }
      };
      const pitch3 = id("_pitch3");
      const hall = id("_hall");
      const halfB = id("_pitch1_hb");
      const court2 = id("_court2");
      if (pitch3)
        add(
          {
            resourceId: pitch3,
            kind: "hire",
            title: "Corporate five-a-side league",
            start: at(2, "20:00"),
            end: at(2, "21:30"),
            headcount: 20,
            customer: {
              kind: "external",
              name: "Gulf Corporate League",
              email: "fixtures@gcl.example",
              phone: null,
            },
          },
          reem,
        );
      if (hall)
        add(
          {
            resourceId: hall,
            kind: "hold",
            title: "Open day set-up",
            start: at(5, "08:00"),
            end: at(5, "12:00"),
            headcount: 10,
            customer: { kind: "internal", label: "Open day" },
          },
          reem,
        );
      if (halfB && sara)
        add(
          {
            resourceId: halfB,
            kind: "hire",
            title: "Adam's birthday kickabout",
            start: at(3, "10:00"),
            end: at(3, "12:00"),
            headcount: 14,
            customer: { kind: "member", userId: sara.id },
          },
          reem,
        );
      if (court2 && sara)
        add(
          {
            resourceId: court2,
            kind: "hire",
            title: "Family tennis",
            start: at(1, "07:00"),
            end: at(1, "08:00"),
            headcount: 4,
            customer: { kind: "member", userId: sara.id },
          },
          sara,
          "family",
        );
      const pitch2 = id("_pitch2");
      if (pitch2) {
        blocks.push({
          id: nid<"facilityBlock">("fbl"),
          resourceId: pitch2,
          kind: "maintenance",
          reason: "Re-turfing the goal mouths",
          start: at(4, "06:00"),
          end: at(4, "13:00"),
          createdByUserId: reem.id,
          createdAt: world.now.toISOString(),
        });
      }
      const venue = resources.find(
        (r) => r.branchScopeId === downtown.scopeId && r.kind === "venue",
      );
      if (venue)
        blocks.push({
          id: nid<"facilityBlock">("fbl"),
          resourceId: venue.id,
          kind: "blackout",
          reason: "Venue hired for the national day festival",
          ...blackoutSpan(day(30), day(31), tz),
          createdByUserId: reem.id,
          createdAt: world.now.toISOString(),
        });
    }
  }

  // --- methods ---------------------------------------------------------------------------------------
  const methods: FacilitiesMethods = {
    facilities: (query = {}) =>
      run(() => {
        const u = currentUser();
        need(u, "facilities.view", "see facilities");
        return {
          facilities: orderedFacilities(query.branchScopeId).map(facilityView),
          settings: { ...settings },
          branches: world.branches.map((b) => ({
            scopeId: b.scopeId,
            name: b.name,
            currency: currencyOf(b.scopeId),
            timeZone: tzOf(b.scopeId),
            location: b.location ?? null,
          })),
          can: { manage: can(u, "facilities.manage"), book: can(u, "facilities.book") },
        };
      }),

    updateFacility: (input) =>
      idempotent("updateFacility", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "facilities.manage", "change facilities");
        const r = resourceOr404(input.resourceId);
        const p = profileOf(r.id);
        if (p.version !== input.version)
          throw new ApiError("aborted", "This facility changed while you were editing");
        const before = auditSnapshot({ ...p, name: r.name, capacity: r.capacity });
        const next: FacilityProfile = {
          ...p,
          ...(input.openingHours !== undefined ? { openingHours: input.openingHours } : {}),
          ...(input.pricing !== undefined ? { pricing: input.pricing } : {}),
          ...(input.publicBooking !== undefined ? { publicBooking: input.publicBooking } : {}),
          ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
        };
        if (next.pricing && next.pricing.currency !== currencyOf(r.branchScopeId))
          throw new ApiError(
            "invalid_argument",
            `${branchName(r.branchScopeId)} bills in ${currencyOf(r.branchScopeId)}`,
          );
        const withPrice = {
          ...next,
          pricing: next.pricing ?? effectivePricing(r.id, resources, profiles).pricing,
        };
        const problem = validateProfile(withPrice);
        if (problem) throw new ApiError("invalid_argument", problem);
        if (input.name !== undefined) {
          const name = input.name.trim();
          if (!name) throw new ApiError("invalid_argument", "A facility needs a name");
          if (
            resources.some(
              (x) =>
                x.id !== r.id &&
                x.parentId === r.parentId &&
                x.branchScopeId === r.branchScopeId &&
                x.name.toLowerCase() === name.toLowerCase(),
            )
          )
            throw new ApiError("invalid_argument", `"${name}" already exists here`);
          r.name = name;
        }
        if (input.capacity !== undefined) {
          if (input.capacity !== null && (!Number.isInteger(input.capacity) || input.capacity < 1))
            throw new ApiError("invalid_argument", "Capacity must be a whole number of at least 1");
          r.capacity = input.capacity;
        }
        Object.assign(p, next, { version: p.version + 1 });
        recordAudit({
          action: "facility.updated",
          target: { type: "facility", id: r.id, label: labelOf(r) },
          before,
          after: auditSnapshot({ ...p, name: r.name, capacity: r.capacity }),
          idempotencyKey: input.idempotencyKey,
          scopePath: scopePathOf(r.branchScopeId),
        });
        return facilityView(r);
      }),

    subdivideFacility: (input) =>
      idempotent("subdivideFacility", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "facilities.manage", "divide facilities");
        const parent = resourceOr404(input.resourceId);
        const plan = planSubdivision(parent, input.plan, resources);
        if (!plan.ok) throw new ApiError("invalid_argument", plan.reason);
        const made = plan.parts.map((part, i) => {
          const r: SchedulingResource = {
            ...part,
            id: `${parent.id}_s${resources.length + i}` as Id<"resource">,
            order: resources.length + i,
          };
          return r;
        });
        resources.push(...made);
        recordAudit({
          action: "facility.subdivided",
          target: { type: "facility", id: parent.id, label: labelOf(parent) },
          after: { parts: made.map((m) => m.name) },
          idempotencyKey: input.idempotencyKey,
          scopePath: scopePathOf(parent.branchScopeId),
        });
        return made.map(facilityView);
      }),

    addFacilityBlock: (input) => {
      const body = () => {
        const u = currentUser();
        need(u, "facilities.manage", "close facilities");
        const r = resourceOr404(input.resourceId);
        const problem = validateBlock(input);
        if (problem) throw new ApiError("invalid_argument", problem);
        const start = new Date(input.start).toISOString();
        const end = new Date(input.end).toISOString();
        const clashing = bookings.filter(
          (b) =>
            isLiveBooking(b) &&
            b.start < end &&
            start < b.end &&
            resourcesOverlap(b.resourceId, r.id, resources),
        );
        const clashingSessions = sessionSlots()
          .filter(
            (s) =>
              s.status !== "cancelled" &&
              s.start < end &&
              start < s.end &&
              s.resourceIds.some((x) => resourcesOverlap(x, r.id, resources)),
          )
          .map((s) => ({ id: s.id as Id<"event">, title: s.title, start: s.start, end: s.end }));
        if (input.dryRun)
          return {
            block: null,
            clashingBookings: clashing.map((b) => bookingView(b, u)),
            clashingSessions,
          };
        if (clashing.length && !input.cancelClashingBookings)
          throw new ApiError(
            "failed_precondition",
            `${clashing.length} booking${clashing.length === 1 ? "" : "s"} clash — cancel them with the block, or pick other times`,
          );
        for (const b of clashing)
          cancelBooking(
            b,
            u,
            `${input.kind === "maintenance" ? "Maintenance" : "Blackout"}: ${input.reason.trim()}`,
            `${input.idempotencyKey}:${b.id}`,
          );
        const block: FacilityBlock = {
          id: nid<"facilityBlock">("fbl"),
          resourceId: r.id,
          kind: input.kind,
          reason: input.reason.trim(),
          start,
          end,
          createdByUserId: u.id,
          createdAt: now().toISOString(),
        };
        blocks.push(block);
        recordAudit({
          action: "facility.blocked",
          target: { type: "facility", id: r.id, label: labelOf(r) },
          after: auditSnapshot(block),
          idempotencyKey: input.idempotencyKey,
          scopePath: scopePathOf(r.branchScopeId),
        });
        return {
          block,
          clashingBookings: clashing.map((b) => bookingView(b, u)),
          clashingSessions,
        };
      };
      return input.dryRun ? run(body) : idempotent("addFacilityBlock", input.idempotencyKey, body);
    },

    removeFacilityBlock: (input) =>
      idempotent("removeFacilityBlock", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "facilities.manage", "reopen facilities");
        const i = blocks.findIndex((b) => b.id === input.blockId);
        if (i < 0) throw new ApiError("not_found", "Block not found");
        const [b] = blocks.splice(i, 1);
        const r = resources.find((x) => x.id === b!.resourceId);
        recordAudit({
          action: "facility.unblocked",
          target: { type: "facility", id: b!.resourceId, label: r ? labelOf(r) : "Facility" },
          before: auditSnapshot(b),
          after: null,
          idempotencyKey: input.idempotencyKey,
          scopePath: r ? scopePathOf(r.branchScopeId) : undefined,
        });
        return { removed: b!.id };
      }),

    setFacilitySettings: (input) =>
      idempotent("setFacilitySettings", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "facilities.manage", "change facility settings");
        const before = auditSnapshot(settings);
        settings.publicBookingEnabled = input.publicBookingEnabled;
        recordAudit({
          action: "facility.updated",
          target: { type: "facility", id: "settings", label: "Facility settings" },
          before,
          after: auditSnapshot(settings),
          idempotencyKey: input.idempotencyKey,
        });
        return { ...settings };
      }),

    facilityBookings: (q) =>
      run(() => {
        const u = currentUser();
        need(u, "facilities.view", "see bookings");
        syncPayments();
        return bookings
          .filter((b) => {
            const r = resources.find((x) => x.id === b.resourceId)!;
            return (
              b.start < q.to &&
              q.from < b.end &&
              (!q.resourceId || resourcesOverlap(b.resourceId, q.resourceId, resources)) &&
              (!q.branchScopeId || r.branchScopeId === q.branchScopeId) &&
              (!q.status || b.status === q.status) &&
              (!q.kind || b.kind === q.kind)
            );
          })
          .sort((a, b) => a.start.localeCompare(b.start))
          .map((b) => bookingView(b, u));
      }),

    previewFacilityBooking: (d) =>
      run(() => {
        const u = currentUser();
        need(u, "facilities.book", "book facilities");
        const p = preview(d);
        return { check: p.check, quote: p.quote, label: labelOf(p.r) };
      }),

    createFacilityBooking: (input) =>
      idempotent("createFacilityBooking", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "facilities.book", "book facilities");
        const { idempotencyKey, acknowledgeWarnings, ...d } = input;
        return bookingView(
          createBooking(d, u, { acknowledgeWarnings, source: "console", idempotencyKey }),
          u,
        );
      }),

    cancelFacilityBooking: (input) =>
      idempotent("cancelFacilityBooking", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "facilities.book", "cancel bookings");
        const reason = input.reason.trim();
        if (!reason) throw new ApiError("invalid_argument", "Give a reason — the hirer sees it");
        const b = bookings.find((x) => x.id === input.bookingId);
        if (!b) throw new ApiError("not_found", "Booking not found");
        return bookingView(cancelBooking(b, u, reason, input.idempotencyKey), u);
      }),

    facilityDay: (q) =>
      run((): FacilityDay => {
        const u = currentUser();
        need(u, "facilities.view", "see facilities");
        syncPayments();
        const list = orderedFacilities(q.branchScopeId);
        const tz = tzOf(list[0]?.branchScopeId ?? world.branches[0]?.scopeId ?? "");
        const dayStart = zonedWallToUtc(`${q.date}T00:00`, tz).toISOString();
        const dayEnd = zonedWallToUtc(`${addDays(q.date, 1)}T00:00`, tz).toISOString();
        const within = (s: { start: string; end: string }) => s.start < dayEnd && dayStart < s.end;
        const sessions = sessionSlots().filter((s) => s.status !== "cancelled" && within(s));
        return {
          date: q.date,
          timeZone: tz,
          rows: list.map((r) => {
            const rtz = tzOf(r.branchScopeId);
            const items: OccupancyItem[] = [
              ...sessions
                .filter((s) => s.resourceIds.some((x) => resourcesOverlap(x, r.id, resources)))
                .map((s) => ({
                  id: s.id,
                  kind: "session" as const,
                  title: s.title,
                  start: s.start,
                  end: s.end,
                  resourceId: s.resourceIds[0]!,
                })),
              ...bookings
                .filter(
                  (b) =>
                    isLiveBooking(b) &&
                    within(b) &&
                    resourcesOverlap(b.resourceId, r.id, resources),
                )
                .map((b) => ({
                  id: b.id,
                  kind: b.kind,
                  title: b.title,
                  start: b.start,
                  end: b.end,
                  resourceId: b.resourceId,
                  status: b.status,
                })),
              ...blocksAffecting(r.id, dayStart, dayEnd, blocks, resources).map((b) => ({
                id: b.id,
                kind: b.kind,
                title: b.reason,
                start: b.start,
                end: b.end,
                resourceId: b.resourceId,
              })),
            ].sort((a, b) => a.start.localeCompare(b.start));
            return {
              facility: { resourceId: r.id, label: labelOf(r), depth: depthOf(r), kind: r.kind },
              open: openSpansOn(effectiveHours(r.id, resources, profiles).hours, q.date, rtz).map(
                ([a, b]) => ({
                  start: new Date(a).toISOString(),
                  end: new Date(b).toISOString(),
                }),
              ),
              items,
            };
          }),
        };
      }),

    facilityUtilisation: (q) =>
      run(() => {
        const u = currentUser();
        need(u, "facilities.view", "see utilisation");
        if (q.to < q.from)
          throw new ApiError("invalid_argument", "The range ends before it starts");
        if (Date.parse(q.to) - Date.parse(q.from) > 92 * DAY)
          throw new ApiError("invalid_argument", "Report on up to 3 months at a time");
        syncPayments();
        const rows = world.branches
          .filter((b) => !q.branchScopeId || b.scopeId === q.branchScopeId)
          .flatMap((b) =>
            utilisationReport({
              resources: resources.filter((r) => r.branchScopeId === b.scopeId),
              profiles,
              blocks,
              bookings,
              sessions: sessionSlots(),
              from: q.from,
              to: q.to,
              timeZone: tzOf(b.scopeId),
            }).map((row) => ({ ...row, branchName: b.name })),
          );
        const revenue = new Map<string, number>();
        for (const r of rows)
          if (r.currency && r.hireRevenueMinor)
            revenue.set(r.currency, (revenue.get(r.currency) ?? 0) + r.hireRevenueMinor);
        return {
          from: q.from,
          to: q.to,
          rows,
          totals: utilisationTotals(rows),
          revenue: [...revenue].map(([currency, amountMinor]) => ({ currency, amountMinor })),
        };
      }),

    // --- app --------------------------------------------------------------------------------------
    bookableFacilities: () =>
      run(() => {
        const u = currentUser();
        if (!isMember(u)) throw new ApiError("permission_denied", "Only academy families can book");
        if (!settings.publicBookingEnabled) return { enabled: false, facilities: [] };
        const facilities: PublicFacilityView[] = orderedFacilities().flatMap((r) => {
          const rules = publicRulesOf(r.id, profiles);
          const pricing = effectivePricing(r.id, resources, profiles).pricing;
          return rules.enabled && pricing
            ? [
                {
                  resourceId: r.id,
                  label: labelOf(r),
                  name: r.name,
                  kind: r.kind,
                  branchName: branchName(r.branchScopeId),
                  timeZone: tzOf(r.branchScopeId),
                  pricing,
                  rules,
                },
              ]
            : [];
        });
        return { enabled: true, facilities };
      }),

    facilityAvailability: (q) =>
      run(() => {
        const u = currentUser();
        if (!isMember(u)) throw new ApiError("permission_denied", "Only academy families can book");
        if (!settings.publicBookingEnabled) return [];
        const r = resourceOr404(q.resourceId);
        const rules = publicRulesOf(r.id, profiles);
        const pricing = effectivePricing(r.id, resources, profiles).pricing;
        if (!rules.enabled || !pricing) throw new ApiError("not_found", "Facility not found");
        const tz = tzOf(r.branchScopeId);
        const dayStart = zonedWallToUtc(`${q.date}T00:00`, tz).toISOString();
        const dayEnd = zonedWallToUtc(`${addDays(q.date, 1)}T00:00`, tz).toISOString();
        return freeStarts(r.id, dayStart, dayEnd, q.minutes, checkCtx(r.branchScopeId)).map(
          (start) => {
            const end = new Date(Date.parse(start) + q.minutes * 60_000).toISOString();
            return { start, end, quote: quoteFacility(pricing, start, end, tz) };
          },
        );
      }),

    bookFacility: (input) =>
      idempotent("bookFacility", input.idempotencyKey, () => {
        const u = currentUser();
        if (!isMember(u)) throw new ApiError("permission_denied", "Only academy families can book");
        if (!settings.publicBookingEnabled)
          throw new ApiError(
            "failed_precondition",
            "Your academy doesn't take bookings in the app",
          );
        const r = resourceOr404(input.resourceId);
        return bookingView(
          createBooking(
            {
              resourceId: r.id,
              kind: "hire",
              title: input.title?.trim() || `${r.name} booking`,
              start: input.start,
              end: input.end,
              headcount: input.headcount,
              customer: { kind: "member", userId: u.id },
            },
            u,
            { acknowledgeWarnings: false, source: "family", idempotencyKey: input.idempotencyKey },
          ),
          u,
        );
      }),

    myFacilityBookings: () =>
      run(() => {
        const u = currentUser();
        syncPayments();
        return bookings
          .filter((b) => b.customer.kind === "member" && b.customer.userId === u.id)
          .sort((a, b) => b.start.localeCompare(a.start))
          .map((b) => bookingView(b, u));
      }),

    cancelMyFacilityBooking: (input) =>
      idempotent("cancelMyFacilityBooking", input.idempotencyKey, () => {
        const u = currentUser();
        const b = bookings.find(
          (x) =>
            x.id === input.bookingId && x.customer.kind === "member" && x.customer.userId === u.id,
        );
        if (!b) throw new ApiError("not_found", "Booking not found");
        if (!familyMayCancel(b, publicRulesOf(b.resourceId, profiles), now()))
          throw new ApiError(
            "failed_precondition",
            "It's too close to the start to cancel in the app — call the academy",
          );
        return bookingView(cancelBooking(b, u, "Cancelled by the family", input.idempotencyKey), u);
      }),
  };

  return {
    methods,
    /** For scheduling's conflict context: live bookings + blocks as slots, headcounts as rosters. */
    scheduleSlots: () => facilityScheduleSlots(bookings, blocks),
    /** Test / seed access. */
    state: { profiles, blocks, bookings, settings },
  };
}
