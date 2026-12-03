import {
  addDays,
  blocksAffecting,
  checkBooking,
  DEFAULT_PUBLIC_RULES,
  describeResource,
  effectiveHours,
  effectivePricing,
  familyMayCancel,
  freeStarts,
  initialBookingStatus,
  isFacility,
  openSpansOn,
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
  type PublicBookingRules,
  type ScheduleSlot,
  type SchedulingResource,
  type WeeklyHours,
  parseId,
  parseIsoDateTime,
  requireMaxLength,
} from "@academorix/domain";
import { newPublicId, withScope, withTenant } from "@academorix/db";
import { resolvePermissions } from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { config, scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller, toIamGrants } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  BlockRow,
  BookingRow,
  HirePackageSaleRow,
  ProfileRow,
  type Block,
  type Booking,
  type Profile,
} from "../../../database/entities/entities";
import { bookingCancelled, bookingCreated, facilityOccupancyChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { noteHirerTenant } from "../../venues/functions/hire-contact-retention";
import { isClearedHirer } from "../../venues/functions/hire-contact-retention-rule";
import {
  readFacilitySettings,
  writeFacilitySettings,
} from "../../bookings/services/settings.service";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import type { ActionContext } from "#lib/kit/action";
import { gate } from "../functions/gate.function";
import { callerName } from "../../venues/functions/caller-name";

/*
 * Facilities & bookings (M11), ported from the fixture adapter. Resources and sessions are
 * scheduling's (read through its internal `occupancy`); profiles, blocks and bookings live
 * here. Every booking is checked by the same conflict engine sessions use, and every change
 * is published (`facility-occupancy-changed`) so scheduling sees it in return.
 */

const DAY = 86_400_000;

// --- wire ------------------------------------------------------------------------------------

export interface PeakWindowWire {
  weekdays: number[];
  from: string;
  to: string;
}
export interface PricingWire {
  currency: string;
  hourlyMinor: number;
  peakHourlyMinor: number | null;
  peak: PeakWindowWire[];
  /** A refundable deposit taken with a hire (once for a recurring hire); absent or 0 = none. */
  depositMinor?: number;
}
export interface PublicRulesWire {
  enabled: boolean;
  slotMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  horizonDays: number;
  cancelHours: number;
}
export interface IntervalWire {
  open: string;
  close: string;
}
export interface QuoteWire {
  currency: string;
  lines: { band: string; minutes: number; hourlyMinor: number; amountMinor: number }[];
  minutes: number;
  totalMinor: number;
}
export interface ResourceWire {
  id: string;
  kind: string;
  name: string;
  branchScopeId: string;
  parentId: string | null;
  capacity: number | null;
  shared: boolean;
  staffId: string | null;
  sportKeys: string[];
  order: number;
}
export interface BlockWire {
  id: string;
  resourceId: string;
  kind: string;
  reason: string;
  start: string;
  end: string;
  createdByUserId: string;
  createdAt: string;
}
export interface FacilityViewWire {
  resource: ResourceWire;
  label: string;
  branchName: string;
  timeZone: string;
  depth: number;
  childIds: string[];
  profile: {
    resourceId: string;
    openingHours: IntervalWire[][] | null;
    pricing: PricingWire | null;
    publicBooking: PublicRulesWire;
    notes: string | null;
    version: number;
  };
  hours: IntervalWire[][];
  hoursFrom: string | null;
  pricing: PricingWire | null;
  pricingFrom: string | null;
  blocks: BlockWire[];
  upcomingBookings: number;
}
export interface BookingViewWire {
  id: string;
  resourceId: string;
  kind: string;
  status: string;
  title: string;
  start: string;
  end: string;
  headcount: number;
  customer: {
    kind: string;
    label?: string;
    userId?: string;
    name?: string;
    email?: string | null;
    phone?: string | null;
  };
  quote: QuoteWire | null;
  orderId: string | null;
  source: string;
  createdByUserId: string;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  version: number;
  label: string;
  branchName: string;
  timeZone: string;
  orderNumber: string | null;
  canCancel: boolean;
  /** Set on an occurrence of a recurring hire. */
  seriesId: string | null;
  /** The refundable deposit this booking carries (null = none). */
  deposit: DepositWire | null;
}
export interface DepositWire {
  amountMinor: number;
  currency: string;
  /** pending | held | released | kept */
  status: string;
  settledAt: string | null;
  /** Why it was kept. */
  note: string | null;
  /** The caller may release or keep it now (`facilities.manage`, after the hire ended). */
  canSettle: boolean;
}
export interface BookingCheckWire {
  issues: { kind: string; severity: string; message: string; withId?: string }[];
  blocked: boolean;
  needsAcknowledgement: boolean;
  reason: string | null;
}
export interface CustomerInput {
  kind: string;
  label?: string;
  userId?: string;
  name?: string;
  email?: string | null;
  phone?: string | null;
}
export interface BookingDraftWire {
  resourceId: string;
  kind: string;
  title: string;
  start: string;
  end: string;
  headcount: number;
  customer: CustomerInput;
}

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
            removed: isClearedHirer(b.customerName),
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

const depthOf = (c: Ctx, r: SchedulingResource) => resourceAncestors(r.id, c.resources).length;
export const labelOf = (c: Ctx, r: SchedulingResource) => describeResource(r, c.resources);
export function branchNameOf(c: Ctx, r: SchedulingResource) {
  const top = [r.id, ...resourceAncestors(r.id, c.resources)].at(-1);
  return c.resources.find((x) => x.id === top)?.name ?? "";
}

function blockWire(b: FacilityBlock): BlockWire {
  return { ...b };
}

function facilityView(c: Ctx, r: SchedulingResource): FacilityViewWire {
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
  await publishOccupancyFor(a.tenantID, rows);
}

/** `publishOccupancy` for a change no member made (a provider's signed payment path): the academy's id alone. */
export async function publishOccupancyFor(tenantId: string, rows: (Booking | Block)[]) {
  for (const row of rows) {
    const isBooking = "headcount" in row;
    await facilityOccupancyChanged.publish({
      version: 1,
      tenantId,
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

// --- console ---------------------------------------------------------------------------------------

/** Every space with inherited hours / pricing, blocks and upcoming bookings. `facilities.view`. */
export const facilities = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/facilities" },
  async (q: {
    branchScopeId?: Query<"branchScopeId">;
  }): Promise<{
    facilities: FacilityViewWire[];
    settings: { publicBookingEnabled: boolean; currency: string };
    branches: {
      scopeId: string;
      name: string;
      currency: string;
      timeZone: string;
      location: { lat: number; lng: number } | null;
    }[];
    can: { manage: boolean; book: boolean };
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      requirePermission(a, "facilities.view", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const now = new Date();
        const c = await loadCtx(em, a, now, new Date(now.getTime() + DAY));
        const list = c.resources
          .filter((r) => isFacility(r) && (!q.branchScopeId || r.branchScopeId === q.branchScopeId))
          .filter((r) =>
            a.grantedPaths.some((g) => r.scopePath === g || r.scopePath.startsWith(`${g}.`)),
          );
        return {
          facilities: list.map((r) => facilityView(c, r)),
          settings: { publicBookingEnabled: c.publicBookingEnabled, currency: c.currency },
          // One row per branch that has a venue here (added BE-2, 2026-09-30: the console's
          // branch filter). Currency and zone are the academy's; no pin is stored here yet.
          branches: [
            ...new Map(
              list.map((r) => [
                r.branchScopeId as string,
                {
                  scopeId: r.branchScopeId as string,
                  name: branchNameOf(c, r),
                  currency: c.currency,
                  timeZone: c.timeZone,
                  location: null,
                },
              ]),
            ).values(),
          ],
          can: { manage: can(a, "facilities.manage", null), book: can(a, "facilities.book", null) },
        };
      });
    }),
);

interface UpdateFacilityRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  resourceId: string;
  version: number;
  name?: string;
  capacity?: number | null;
  openingHours?: IntervalWire[][] | null;
  pricing?: PricingWire | null;
  publicBooking?: PublicRulesWire;
  notes?: string | null;
}

/** Hours, pricing, public rules, notes (+ name / capacity on the resource). Optimistic lock. */
export const updateFacility = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/facilities/:resourceId" },
  async (req: UpdateFacilityRequest): Promise<FacilityViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateFacility",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const view = await withTenant(orm, a, async (em) => {
            const now = new Date();
            const c = await loadCtx(em, a, now, now);
            const r = facilityOr404(c, req.resourceId);
            requirePermission(a, "facilities.manage", r.scopePath);
            const row = c.profileRows.find((p) => p.resourceId === r.id);
            if ((row?.version ?? 0) !== req.version)
              throw coded.aborted(
                "facilities_this_facility_changed_while_you_were",
                "this facility changed while you were editing",
              );
            const current = row ? profileOf(row) : null;
            const next: Omit<FacilityProfile, "version"> = {
              resourceId: r.id,
              openingHours:
                req.openingHours !== undefined
                  ? (req.openingHours as WeeklyHours | null)
                  : (current?.openingHours ?? null),
              pricing:
                req.pricing !== undefined
                  ? (req.pricing as FacilityPricing | null)
                  : (current?.pricing ?? null),
              publicBooking:
                (req.publicBooking as PublicBookingRules | undefined) ??
                current?.publicBooking ??
                DEFAULT_PUBLIC_RULES,
              notes: req.notes !== undefined ? req.notes?.trim() || null : (current?.notes ?? null),
            };
            if (next.pricing && next.pricing.currency !== c.currency)
              throw coded.invalidArgument(
                "facilities_academy_bills",
                `the academy bills in ${c.currency}`,
              );
            const problem = validateProfile({
              ...next,
              pricing: next.pricing ?? effectivePricing(r.id, c.resources, c.profiles).pricing,
            });
            if (problem) throw coded.invalidArgument("facilities_invalid_argument", problem);
            if (req.name !== undefined || req.capacity !== undefined) {
              if (req.name !== undefined) {
                const name = req.name.trim();
                if (!name)
                  throw coded.invalidArgument(
                    "facilities_facility_needs_name",
                    "a facility needs a name",
                  );
                if (
                  c.resources.some(
                    (x) =>
                      x.id !== r.id &&
                      x.parentId === r.parentId &&
                      x.branchScopeId === r.branchScopeId &&
                      x.name.toLowerCase() === name.toLowerCase(),
                  )
                )
                  throw coded.invalidArgument(
                    "facilities_already_exists_here",
                    `"${name}" already exists here`,
                  );
              }
              if (
                req.capacity !== undefined &&
                req.capacity !== null &&
                (!Number.isInteger(req.capacity) || req.capacity < 1)
              )
                throw coded.invalidArgument(
                  "facilities_capacity_must_be_whole_number",
                  "capacity must be a whole number of at least 1",
                );
              const updated = await scheduling.updateResource({
                resourceId: r.id,
                name: req.name,
                capacity: req.capacity,
              });
              r.name = updated.name;
              r.capacity = updated.capacity;
            }
            if (row) {
              row.openingHours = next.openingHours;
              row.pricing = next.pricing;
              row.publicBooking = next.publicBooking;
              row.notes = next.notes;
              row.version += 1;
              row.updatedAt = now;
            } else
              em.create(ProfileRow, {
                resourceId: r.id as never,
                tenantId: a.tenantID as never,
                scopeId: r.branchScopeId as never,
                scopePath: r.scopePath,
                openingHours: next.openingHours,
                pricing: next.pricing,
                publicBooking: next.publicBooking,
                notes: next.notes,
                version: 1,
                updatedAt: now,
              });
            await em.flush();
            const fresh = await em.find(ProfileRow, {});
            c.profiles = fresh.map(profileOf);
            return { view: facilityView(c, r), scopePath: r.scopePath };
          });
          await recordAudit(a, a.tenantID, {
            action: "facility.updated",
            scopePath: view.scopePath,
            target: { type: "facility", id: req.resourceId, label: view.view.label },
            changes: [{ field: "version", after: view.view.profile.version, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, view.scopePath, "facility", req.resourceId, "update"),
            ),
          );
          return view.view;
        },
      );
    }),
);

/** Split a space (half pitches, lanes, courts). `facilities.manage`. */
export const subdivideFacility = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/:resourceId/subdivide",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    resourceId: string;
    plan: { kind: string; names: string[]; capacityEach: number | null };
  }): Promise<{ facilities: FacilityViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "subdivideFacility",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const res = await withTenant(orm, a, async (em) => {
            const now = new Date();
            const before = await loadCtx(em, a, now, now);
            const parent = facilityOr404(before, req.resourceId);
            requirePermission(a, "facilities.manage", parent.scopePath);
            const made = await scheduling.subdivideResource({
              resourceId: parent.id,
              plan: req.plan,
            });
            const c = await loadCtx(em, a, now, now);
            return {
              label: labelOf(c, parent),
              scopePath: parent.scopePath,
              views: made.created.map((m) => facilityView(c, facilityOr404(c, m.id))),
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "facility.subdivided",
            scopePath: res.scopePath,
            target: { type: "facility", id: req.resourceId, label: res.label },
            changes: [
              { field: "parts", after: res.views.map((v) => v.resource.name), class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          for (const v of res.views) {
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, res.scopePath, "facility", v.resource.id, "create"),
              ),
            );
          }
          return { facilities: res.views };
        },
      );
    }),
);

interface AddBlockRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  resourceId: string;
  kind: string;
  reason: string;
  start: string;
  end: string;
  dryRun?: boolean;
  cancelClashingBookings?: boolean;
}

interface BlockResultWire {
  block: BlockWire | null;
  clashingBookings: BookingViewWire[];
  clashingSessions: { id: string; title: string; start: string; end: string }[];
}

/**
 * Blackout / maintenance. `dryRun` reports clashes; clashing live bookings refuse unless
 * `cancelClashingBookings`; clashing sessions are reported (scheduling moves them).
 */
export const addFacilityBlock = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/facilities/blocks" },
  async (req: AddBlockRequest): Promise<BlockResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      if (req.kind !== "blackout" && req.kind !== "maintenance")
        throw coded.invalidArgument(
          "facilities_kind_is_blackout_maintenance",
          "kind is blackout | maintenance",
        );
      const problem = validateBlock(req);
      if (problem) throw coded.invalidArgument("facilities_invalid_argument", problem);
      const run = async () => {
        const orm = await getOrm();
        const out = await withTenant(orm, a, async (em) => {
          if (!req.dryRun) await lock(em, a.tenantID);
          const start = new Date(req.start);
          const end = new Date(req.end);
          const c = await loadCtx(em, a, start, end);
          const r = facilityOr404(c, req.resourceId);
          requirePermission(a, "facilities.manage", r.scopePath);
          const s = start.toISOString();
          const e = end.toISOString();
          const clashing = c.bookingRows.filter(
            (b) =>
              b.status !== "cancelled" &&
              b.startsAt.toISOString() < e &&
              s < b.endsAt.toISOString() &&
              resourcesOverlap(b.resourceId as Id<"resource">, r.id, c.resources),
          );
          const clashingSessions = c.sessions
            .filter(
              (x) =>
                x.status !== "cancelled" &&
                x.start < e &&
                s < x.end &&
                x.resourceIds.some((id) => resourcesOverlap(id, r.id, c.resources)),
            )
            .map((x) => ({ id: x.id, title: x.title, start: x.start, end: x.end }));
          if (req.dryRun)
            return {
              block: null,
              clashing,
              clashingSessions,
              c,
              changed: [] as (Booking | Block)[],
              scopePath: r.scopePath,
              label: labelOf(c, r),
            };
          if (clashing.length && !req.cancelClashingBookings)
            throw coded.failedPrecondition(
              "facilities_booking_clash_cancel_them",
              `${clashing.length} booking${clashing.length === 1 ? "" : "s"} clash — cancel them with the block, or pick other times`,
            );
          // A space held for a package quote's pay link (ACA-1498) goes only when the link is withdrawn: a block that
          // cancelled it would leave the hirer a live link for a space that is no longer held.
          const held = clashing.length
            ? await em.count(HirePackageSaleRow, {
                bookingId: { $in: clashing.map((b) => b.id) },
                state: { $in: ["quoted", "awaiting_payment"] },
              })
            : 0;
          if (held)
            throw coded.failedPrecondition(
              "facilities_booking_held_by_pay_link",
              "a clashing space is held for a quote's pay link: withdraw the pay link from the quote first, or pick other times",
            );
          const reason = `${req.kind === "maintenance" ? "Maintenance" : "Blackout"}: ${req.reason.trim()}`;
          for (const b of clashing) cancelRow(b, reason);
          const now = new Date();
          const block = em.create(BlockRow, {
            id: newPublicId("facilityBlock"),
            tenantId: a.tenantID as never,
            scopeId: r.branchScopeId as never,
            scopePath: r.scopePath,
            resourceId: r.id as never,
            kind: req.kind,
            reason: req.reason.trim(),
            startsAt: start,
            endsAt: end,
            createdBy: a.userID as never,
            createdAt: now,
            removedAt: null,
          });
          await em.flush();
          return {
            block,
            clashing,
            clashingSessions,
            c,
            changed: [...clashing, block],
            scopePath: r.scopePath,
            label: labelOf(c, r),
          };
        });
        if (!req.dryRun) {
          await publishOccupancy(a, out.changed);
          for (const b of out.clashing) await afterCancel(a, b, b.cancelReason ?? "");
          await recordAudit(a, a.tenantID, {
            action: "facility.blocked",
            scopePath: out.scopePath,
            target: { type: "facility", id: req.resourceId, label: out.label },
            changes: [
              { field: "kind", after: req.kind, class: "public" },
              { field: "span", after: { start: req.start, end: req.end }, class: "public" },
              {
                field: "cancelledBookings",
                after: out.clashing.map((b) => b.id),
                class: "internal",
              },
            ],
            reason: req.reason,
            idempotencyKey: req.idempotencyKey,
          });
          if (out.block) {
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, out.scopePath, "facility_block", out.block.id, "create"),
              ),
            );
          }
        }
        return {
          block: out.block ? blockWire(blockOf(out.block)) : null,
          clashingBookings: out.clashing.map((b) => bookingView(out.c, b, a)),
          clashingSessions: out.clashingSessions,
        };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            {
              tenant: a.tenantID,
              actor: idempotencyActor(a),
              op: "addFacilityBlock",
              key: req.idempotencyKey,
            },
            run,
          );
    }),
);

/** Reopen a space (the block stays, marked removed). `facilities.manage`. */
export const removeFacilityBlock = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/blocks/:blockId/remove",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    blockId: string;
  }): Promise<{ removed: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeFacilityBlock",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const b = await withScope(orm, a, async (em) => {
            const block = await em.findOne(BlockRow, { id: req.blockId as never, removedAt: null });
            if (!block) throw coded.notFound("facilities_block_not_found", "block not found");
            requirePermission(a, "facilities.manage", block.scopePath);
            block.removedAt = new Date();
            await em.flush();
            return block;
          });
          await publishOccupancy(a, [b]);
          await recordAudit(a, a.tenantID, {
            action: "facility.unblocked",
            scopePath: b.scopePath,
            target: { type: "facility", id: b.resourceId, label: b.reason },
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, b.scopePath, "facility_block", b.id, "archive"),
            ),
          );
          return { removed: b.id };
        },
      );
    }),
);

/** The academy switch for app booking and the billing currency. `facilities.manage`. */
export const setFacilitySettings = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/facilities/settings" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    publicBookingEnabled: boolean;
    currency?: string;
  }): Promise<{ publicBookingEnabled: boolean; currency: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      requirePermission(a, "facilities.manage", null);
      if (req.currency !== undefined && !/^[A-Z]{3}$/.test(req.currency))
        throw coded.invalidArgument(
          "facilities_currency_must_be_3_letter",
          "currency must be a 3-letter code",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setFacilitySettings",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, (em) =>
            writeFacilitySettings(
              em,
              a.tenantID,
              {
                publicBookingEnabled: req.publicBookingEnabled,
                ...(req.currency ? { currency: req.currency } : {}),
              },
              a.userID,
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "facility.updated",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "facility", id: "settings", label: "Facility settings" },
            changes: [
              { field: "publicBookingEnabled", after: out.publicBookingEnabled, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { publicBookingEnabled: out.publicBookingEnabled, currency: out.currency };
        },
      );
    }),
);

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
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/facilities/bookings" },
  async (q: BookingsQuery): Promise<{ items: BookingViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("bookings", a.tenantID);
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

/** What a booking would hit, and its price (no writes). `facilities.book`. */
export const previewFacilityBooking = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/bookings/preview",
  },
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
      await gate.requireModule("bookings", a.tenantID);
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

export async function resolveCustomer(
  input: CustomerInput,
  a: AuthData,
  source: "console" | "family",
) {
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
      name: input.name?.trim() || (input.userId === a.userID ? await callerName(a) : "Member"),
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
  const customer = await resolveCustomer(d.customer, a, opts.source);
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
    // An outside hirer's contact is kept 24 months after the hire (hire-contact-retention.ts): note the academy.
    if (customer.kind === "external") await noteHirerTenant(em);
    const created = em.create(BookingRow, {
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
    return { row: created, view: bookingView(c, created, a), label: labelOf(c, p.r) };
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
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/facilities/bookings" },
  async (
    req: BookingDraftWire & {
      idempotencyKey: Header<"Idempotency-Key">;
      acknowledgeWarnings: boolean;
    },
  ): Promise<BookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("bookings", a.tenantID);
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
    const booking = await em.findOne(BookingRow, { id: bookingId as never });
    if (!booking) throw coded.notFound("facilities_booking_not_found", "booking not found");
    const c = await loadCtx(em, a, booking.startsAt, booking.endsAt);
    mayCancel(booking, c);
    // A space held for a package quote's pay link (ACA-1498) goes when the link is withdrawn, never by hand: a hand
    // cancel would leave the hirer a live link for a space that is no longer held.
    const sale = await em.findOne(HirePackageSaleRow, { bookingId });
    if (
      sale &&
      booking.status !== "cancelled" &&
      (sale.state === "awaiting_payment" || sale.state === "quoted")
    )
      throw coded.failedPrecondition(
        "facilities_booking_held_by_pay_link",
        "this space is held for a quote's pay link: withdraw the pay link from the quote instead",
      );
    const cancelled = cancelRow(booking, reason);
    await em.flush();
    return { b: booking, changed: cancelled, view: bookingView(c, booking, a) };
  });
  if (changed) {
    await publishOccupancy(a, [b]);
    await afterCancel(a, b, reason);
  }
  return view;
}

/** Cancel a booking (a paid hire is refunded from its order first). `facilities.book`. */
export const cancelFacilityBooking = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/bookings/:bookingId/cancel",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    bookingId: string;
    reason: string;
  }): Promise<BookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("bookings", a.tenantID);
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

/** Input checks of `facilityDay`: the generated wrapper runs them after the permission check. */
export function prepareFacilityDay(q: {
  date: Query<"date">;
  branchScopeId?: Query<"branchScopeId">;
}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date))
    throw coded.invalidArgument("facilities_date_is_yyyy_mm_dd", "date is YYYY-MM-DD");
}

/** The body of `facilityDay`: the generated wrapper does the session, the permission, the transaction. */
export async function facilityDayHandler(
  { a, em }: ActionContext,
  q: {
    date: Query<"date">;
    branchScopeId?: Query<"branchScopeId">;
  },
  _prepared: ReturnType<typeof prepareFacilityDay>,
): Promise<{
  date: string;
  timeZone: string;
  rows: {
    facility: { resourceId: string; label: string; depth: number; kind: string };
    open: { start: string; end: string }[];
    items: {
      id: string;
      kind: string;
      title: string;
      start: string;
      end: string;
      resourceId: string;
      status?: string;
    }[];
  }[];
}> {
  const probe = await loadCtx(
    em,
    a,
    new Date(`${q.date}T00:00:00Z`),
    new Date(`${q.date}T23:59:00Z`),
  );
  const tz = probe.timeZone;
  const dayStart = zonedWallToUtc(`${q.date}T00:00`, tz).toISOString();
  const dayEnd = zonedWallToUtc(`${addDays(q.date, 1)}T00:00`, tz).toISOString();
  const within = (s: { start: string; end: string }) => s.start < dayEnd && dayStart < s.end;
  const list = probe.resources.filter(
    (r) => isFacility(r) && (!q.branchScopeId || r.branchScopeId === q.branchScopeId),
  );
  return {
    date: q.date,
    timeZone: tz,
    rows: list.map((r) => ({
      facility: {
        resourceId: r.id,
        label: labelOf(probe, r),
        depth: depthOf(probe, r),
        kind: r.kind,
      },
      open: openSpansOn(
        effectiveHours(r.id, probe.resources, probe.profiles).hours,
        q.date,
        tz,
      ).map(([x, y]) => ({
        start: new Date(x).toISOString(),
        end: new Date(y).toISOString(),
      })),
      items: [
        ...probe.sessions
          .filter(
            (s) =>
              s.status !== "cancelled" &&
              within(s) &&
              s.resourceIds.some((x) => resourcesOverlap(x, r.id, probe.resources)),
          )
          .map((s) => ({
            id: s.id,
            kind: "session",
            title: s.title,
            start: s.start,
            end: s.end,
            resourceId: s.resourceIds[0]! as string,
          })),
        ...probe.bookings
          .filter((b) => within(b) && resourcesOverlap(b.resourceId, r.id, probe.resources))
          .map((b) => ({
            id: b.id,
            kind: b.kind,
            title: b.title,
            start: b.start,
            end: b.end,
            resourceId: b.resourceId as string,
            status: b.status,
          })),
        ...blocksAffecting(r.id, dayStart, dayEnd, probe.blocks, probe.resources).map((b) => ({
          id: b.id,
          kind: b.kind,
          title: b.reason,
          start: b.start,
          end: b.end,
          resourceId: b.resourceId as string,
        })),
      ].sort((x, y) => x.start.localeCompare(y.start)),
    })),
  };
}

/** Input checks of `facilityUtilisation`: the generated wrapper runs them after the permission check. */
export function prepareFacilityUtilisation(q: {
  from: Query<"from">;
  to: Query<"to">;
  branchScopeId?: Query<"branchScopeId">;
}) {
  if (q.to < q.from)
    throw coded.invalidArgument(
      "facilities_range_ends_before_it_starts",
      "the range ends before it starts",
    );
  if (Date.parse(q.to) - Date.parse(q.from) > 92 * DAY)
    throw coded.invalidArgument(
      "facilities_report_on_up_to_3_months",
      "report on up to 3 months at a time",
    );
}

/** The body of `facilityUtilisation`: the generated wrapper does the session, the permission, the transaction. */
export async function facilityUtilisationHandler(
  { a, em }: ActionContext,
  q: {
    from: Query<"from">;
    to: Query<"to">;
    branchScopeId?: Query<"branchScopeId">;
  },
  _prepared: ReturnType<typeof prepareFacilityUtilisation>,
): Promise<{
  from: string;
  to: string;
  totals: {
    availableMinutes: number;
    usedMinutes: number;
    utilisation: number;
    hireRevenueMinor: number;
    hireCount: number;
  };
  rows: {
    resourceId: string;
    name: string;
    availableMinutes: number;
    usedMinutes: number;
    utilisation: number;
    hireRevenueMinor: number;
    hireCount: number;
  }[];
}> {
  const c = await loadCtx(
    em,
    a,
    new Date(`${q.from}T00:00:00Z`),
    new Date(`${addDays(q.to, 1)}T00:00:00Z`),
  );
  const rows = utilisationReport({
    resources: c.resources.filter((r) => !q.branchScopeId || r.branchScopeId === q.branchScopeId),
    profiles: c.profiles,
    blocks: c.blocks,
    bookings: c.bookings,
    sessions: c.sessions,
    from: q.from,
    to: q.to,
    timeZone: c.timeZone,
  });
  return {
    from: q.from,
    to: q.to,
    totals: utilisationTotals(rows),
    rows: rows.map((r) => ({
      resourceId: r.resourceId,
      name: r.name,
      availableMinutes: r.availableMinutes,
      usedMinutes: r.usedMinutes,
      utilisation: r.utilisation,
      hireRevenueMinor: r.hireRevenueMinor,
      hireCount: r.hireCount,
    })),
  };
}

// --- the app (families, adult athletes) ----------------------------------------------------------------

const isMember = (a: AuthData) =>
  resolvePermissions(toIamGrants(a), null).has("facilities.book_public");

function requireMember(a: AuthData) {
  if (!isMember(a))
    throw coded.permissionDenied(
      "facilities_only_academy_families_can_book",
      "only academy families can book",
    );
}

/** Input checks of `bookableFacilities`: the generated wrapper runs them after the permission check. */
export function prepareBookableFacilities(a: ActionContext["a"]) {
  requireMember(a);
}

/** The body of `bookableFacilities`: the generated wrapper does the session, the permission, the transaction. */
export async function bookableFacilitiesHandler(
  { a, em }: ActionContext,
  _prepared: ReturnType<typeof prepareBookableFacilities>,
): Promise<{
  enabled: boolean;
  facilities: {
    resourceId: string;
    label: string;
    name: string;
    kind: string;
    branchName: string;
    timeZone: string;
    pricing: PricingWire;
    rules: PublicRulesWire;
  }[];
}> {
  const now = new Date();
  const c = await loadCtx(em, a, now, now);
  if (!c.publicBookingEnabled) return { enabled: false, facilities: [] };
  return {
    enabled: true,
    facilities: c.resources.filter(isFacility).flatMap((r) => {
      const rules = publicRulesOf(r.id, c.profiles);
      const pricing = effectivePricing(r.id, c.resources, c.profiles).pricing;
      return rules.enabled && pricing
        ? [
            {
              resourceId: r.id,
              label: labelOf(c, r),
              name: r.name,
              kind: r.kind,
              branchName: branchNameOf(c, r),
              timeZone: c.timeZone,
              pricing: pricing as PricingWire,
              rules,
            },
          ]
        : [];
    }),
  };
}

/** Input checks of `facilityAvailability`: the generated wrapper runs them after the permission check. */
export function prepareFacilityAvailability(
  a: ActionContext["a"],
  q: {
    resourceId: Query<"resourceId">;
    date: Query<"date">;
    minutes: Query<number, "minutes">;
  },
) {
  requireMember(a);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date))
    throw coded.invalidArgument("facilities_date_is_yyyy_mm_dd", "date is YYYY-MM-DD");
}

/** The body of `facilityAvailability`: the generated wrapper does the session, the permission, the transaction. */
export async function facilityAvailabilityHandler(
  { a, em }: ActionContext,
  q: {
    resourceId: Query<"resourceId">;
    date: Query<"date">;
    minutes: Query<number, "minutes">;
  },
  _prepared: ReturnType<typeof prepareFacilityAvailability>,
): Promise<{
  slots: { start: string; end: string; quote: QuoteWire }[];
}> {
  const probe = await loadCtx(
    em,
    a,
    new Date(`${q.date}T00:00:00Z`),
    new Date(`${addDays(q.date, 1)}T00:00:00Z`),
  );
  if (!probe.publicBookingEnabled) return { slots: [] };
  const r = facilityOr404(probe, q.resourceId);
  const rules = publicRulesOf(r.id, probe.profiles);
  const pricing = effectivePricing(r.id, probe.resources, probe.profiles).pricing;
  if (!rules.enabled || !pricing)
    throw coded.notFound("facilities_facility_not_found", "facility not found");
  const tz = probe.timeZone;
  const dayStart = zonedWallToUtc(`${q.date}T00:00`, tz).toISOString();
  const dayEnd = zonedWallToUtc(`${addDays(q.date, 1)}T00:00`, tz).toISOString();
  return {
    slots: freeStarts(r.id, dayStart, dayEnd, q.minutes, checkCtx(probe)).map((start) => {
      const end = new Date(Date.parse(start) + q.minutes * 60_000).toISOString();
      return { start, end, quote: quoteFacility(pricing, start, end, tz) as QuoteWire };
    }),
  };
}

/** A member hire in the app: priced, and billed through a commerce order (booking-created). */
export const bookFacility = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/facilities/book" },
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
      await gate.requireModule("facilities", a.tenantID);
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
              customer: { kind: "member", userId: a.userID, name: await callerName(a) },
            },
            { acknowledgeWarnings: false, source: "family", idempotencyKey: req.idempotencyKey },
          );
        },
      );
    }),
);

/** The body of `myFacilityBookings`: the generated wrapper does the session, the permission, the transaction. */
export async function myFacilityBookingsHandler({
  a,
  em,
}: ActionContext): Promise<{ items: BookingViewWire[] }> {
  const rows = await em.find(
    BookingRow,
    { customerUserId: a.userID as never },
    { orderBy: { startsAt: "desc" }, limit: 100 },
  );
  const now = new Date();
  const c = await loadCtx(em, a, now, now);
  return { items: rows.map((b) => bookingView(c, b, a)) };
}

/** A family cancels their own hire before the space's cut-off. */
export const cancelMyFacilityBooking = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/my-bookings/:bookingId/cancel",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    bookingId: string;
  }): Promise<BookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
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
