/**
 * Recurring hires and refundable deposits (row 2.34).
 *
 * A hire series is a weekly rule; every occurrence is an ordinary booking carrying `seriesId`,
 * checked by the same conflict engine inside the tenant's booking lock, so one occurrence can be
 * skipped without touching the others. A member's occurrences are each priced by commerce (the
 * `booking-created` event); the space's refundable deposit rides on the first occurrence's order
 * and is released (a wallet refund of that order line) or kept after the last hire ended.
 */
import {
  depositDecisionBlocker,
  hireSeriesOccurrences,
  initialBookingStatus,
  validateHireSeriesRule,
  type DepositDecision,
  type DepositStatus,
  type HireSeriesRule,
  type Iso,
} from "@academorix/domain";
import { newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { commerce } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import {
  afterCancel,
  afterCreate,
  bookingView,
  branchNameOf,
  cancelRow,
  checkDraftShape,
  facilityOr404,
  labelOf,
  loadCtx,
  lock,
  preview,
  publishOccupancy,
  resolveCustomer,
  type BookingDraftWire,
  type BookingViewWire,
  type Ctx,
  type CustomerInput,
} from "./endpoints.action";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  BookingRow,
  HirePackageSaleRow,
  HireSeriesRow,
  type Booking,
  type HireSeries,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { noteHirerTenant } from "../../venues/functions/hire-contact-retention";
import { isClearedHirer } from "../../venues/functions/hire-contact-retention-rule";
import { gate } from "../functions/gate.function";

type Caller = AuthData & { tenantID: string };

// --- wire -------------------------------------------------------------------------------------

export interface HireSeriesRuleWire {
  /** 0 = Sunday … 6 = Saturday, in the academy's zone. */
  weekdays: number[];
  /** Local `HH:mm`. */
  from: string;
  /** Local `HH:mm` (`24:00` allowed). */
  to: string;
  /** `YYYY-MM-DD`. */
  firstDate: string;
  /** `YYYY-MM-DD`. */
  lastDate: string;
  /** 1 = every week, 2 = every other week … */
  everyWeeks: number;
}

export interface HireSeriesDraftWire {
  resourceId: string;
  title: string;
  headcount: number;
  /** `member` (userId) or `external` (name, email, phone). */
  customer: CustomerInput;
  rule: HireSeriesRuleWire;
}

export interface SeriesOccurrenceWire {
  /** Local date of the occurrence. */
  date: string;
  start: string;
  end: string;
  /** False when a session, block, booking or closed hours stops it. */
  bookable: boolean;
  /** Bookable only after the caller confirms a warning. */
  needsAcknowledgement: boolean;
  reason: string | null;
  /** The occurrence's price (VAT excluded), integer minor units; null = the space has no price. */
  quoteMinor: number | null;
}

export interface HireSeriesPreviewWire {
  label: string;
  timeZone: string;
  currency: string;
  occurrences: SeriesOccurrenceWire[];
  bookable: number;
  clashes: number;
  /** Sum of the bookable occurrences' prices, integer minor units. */
  totalMinor: number;
  /** The refundable deposit taken once with the first occurrence (0 = none). */
  depositMinor: number;
}

export interface HireSeriesViewWire {
  id: string;
  resourceId: string;
  label: string;
  branchName: string;
  timeZone: string;
  title: string;
  /** active | cancelled */
  status: string;
  rule: HireSeriesRuleWire;
  headcount: number;
  customer: {
    kind: string;
    userId: string | null;
    name: string;
    email: string | null;
    phone: string | null;
    /** True once the retention job cleared an outside hirer's contact (ACA-749): show "hirer removed", not the name. */
    removed: boolean;
  };
  depositMinor: number;
  currency: string;
  /** Local dates left out when the series was made (they clashed). */
  skippedDates: string[];
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  version: number;
  occurrences: BookingViewWire[];
  /** Live occurrences that haven't started yet. */
  upcoming: number;
  /** Sum of the live occurrences' prices, integer minor units. */
  totalMinor: number;
  /** The caller may skip an occurrence or cancel the series (`facilities.book`). */
  canManage: boolean;
}

// --- helpers ----------------------------------------------------------------------------------

function ruleOf(w: HireSeriesRuleWire): HireSeriesRule {
  const rule = {
    weekdays: [...(w.weekdays ?? [])].sort((x, y) => x - y),
    from: w.from,
    to: w.to,
    firstDate: w.firstDate,
    lastDate: w.lastDate,
    everyWeeks: w.everyWeeks,
  } as HireSeriesRule;
  const problem = validateHireSeriesRule(rule);
  if (problem) throw coded.invalidArgument("facilities_series_invalid_input", problem);
  return rule;
}

function ruleSpan(rule: HireSeriesRule, timeZone: string) {
  const occ = hireSeriesOccurrences(rule, timeZone);
  return { occ, from: new Date(occ[0]!.start), to: new Date(occ[occ.length - 1]!.end) };
}

function checkSeriesDraft(d: HireSeriesDraftWire) {
  const title = (d.title ?? "").trim();
  if (!title) throw coded.invalidArgument("facilities_give_hire_title", "give the hire a title");
  if (title.length > 120)
    throw coded.invalidArgument(
      "facilities_keep_title_under_120_characters",
      "keep the title under 120 characters",
    );
  if (!Number.isInteger(d.headcount) || d.headcount < 0 || d.headcount > 100_000)
    throw coded.invalidArgument(
      "facilities_headcount_is_whole_number",
      "headcount is a whole number",
    );
  if (d.customer?.kind !== "member" && d.customer?.kind !== "external")
    throw coded.invalidArgument(
      "facilities_hire_needs_hirer",
      "a hire needs a hirer (a member or an external customer)",
    );
  return title;
}

function draftFor(
  d: HireSeriesDraftWire,
  title: string,
  o: { start: string; end: string },
): BookingDraftWire {
  return {
    resourceId: d.resourceId,
    kind: "hire",
    title,
    start: o.start,
    end: o.end,
    headcount: d.headcount,
    customer: d.customer,
  };
}

/** Every occurrence of the draft, checked against the board (no writes). */
function planSeries(c: Ctx, d: HireSeriesDraftWire, title: string, rule: HireSeriesRule) {
  const occ = hireSeriesOccurrences(rule, c.timeZone);
  let depositMinor = 0;
  const items = occ.map((o) => {
    const draft = draftFor(d, title, o);
    checkDraftShape(draft);
    const p = preview(c, draft);
    depositMinor = Math.max(depositMinor, p.depositMinor);
    return { o, draft, p };
  });
  return { items, depositMinor };
}

function seriesView(c: Ctx, s: HireSeries, rows: Booking[], a: AuthData): HireSeriesViewWire {
  const r = c.resources.find((x) => x.id === s.resourceId);
  const live = rows.filter((b) => b.status !== "cancelled");
  const now = Date.now();
  return {
    id: s.id,
    resourceId: s.resourceId,
    label: r ? labelOf(c, r) : "Space",
    branchName: r ? branchNameOf(c, r) : "",
    timeZone: c.timeZone,
    title: s.title,
    status: s.status,
    rule: { ...s.rule, weekdays: [...s.rule.weekdays] },
    headcount: s.headcount,
    customer: {
      kind: s.customerKind,
      userId: s.customerUserId ?? null,
      name: s.customerName,
      email: s.customerEmail ?? null,
      phone: s.customerPhone ?? null,
      removed: s.customerKind === "external" && isClearedHirer(s.customerName),
    },
    depositMinor: s.depositMinor,
    currency: s.currency ?? c.currency,
    skippedDates: [...(s.skippedDates ?? [])],
    createdAt: s.createdAt.toISOString(),
    cancelledAt: s.cancelledAt?.toISOString() ?? null,
    cancelReason: s.cancelReason ?? null,
    version: s.version,
    occurrences: [...rows]
      .sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime())
      .map((b) => bookingView(c, b, a)),
    upcoming: live.filter((b) => b.startsAt.getTime() > now).length,
    totalMinor: live.reduce((sum, b) => sum + (b.quote?.totalMinor ?? 0), 0),
    canManage: can(a, "facilities.book", s.scopePath),
  };
}

function inGrants(a: AuthData, scopePath: string) {
  return a.grantedPaths.some((g) => scopePath === g || scopePath.startsWith(`${g}.`));
}

async function seriesOr404(em: EntityManager, a: AuthData, seriesId: string) {
  const s = await em.findOne(HireSeriesRow, { id: seriesId as never });
  if (!s || !inGrants(a, s.scopePath))
    throw coded.notFound("facilities_recurring_hire_not_found", "recurring hire not found");
  return s;
}

// --- read -------------------------------------------------------------------------------------

/** Recurring hires with their occurrences, newest first. `facilities.view`. */
export const facilityHireSeries = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/facilities/series" },
  async (q: {
    /** active | cancelled; omit for both. */
    status?: Query<string>;
  }): Promise<{ items: HireSeriesViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      requirePermission(a, "facilities.view", null);
      if (q.status && q.status !== "active" && q.status !== "cancelled")
        throw coded.invalidArgument(
          "facilities_status_is_active_cancelled",
          "status is active | cancelled",
        );
      const orm = await getOrm();
      const now = new Date();
      const c = await withTenant(orm, a, (em) => loadCtx(em, a, now, now));
      return withScope(orm, a, async (em) => {
        const series = await em.find(HireSeriesRow, q.status ? { status: q.status } : {}, {
          orderBy: { createdAt: "desc" },
          limit: 200,
        });
        const rows = series.length
          ? await em.find(BookingRow, { seriesId: { $in: series.map((s) => s.id) as never[] } })
          : [];
        return {
          items: series.map((s) =>
            seriesView(
              c,
              s,
              rows.filter((b) => b.seriesId === s.id),
              a,
            ),
          ),
        };
      });
    }),
);

/** What a recurring hire would book, clash with and cost (no writes). `facilities.book`. */
export const previewFacilityHireSeries = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/facilities/series/preview" },
  async (d: HireSeriesDraftWire): Promise<HireSeriesPreviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      requirePermission(a, "facilities.book", null);
      const title = checkSeriesDraft(d);
      const rule = ruleOf(d.rule);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const zone = (await loadCtx(em, a, new Date(), new Date())).timeZone;
        const span = ruleSpan(rule, zone);
        const c = await loadCtx(em, a, span.from, span.to);
        const r = facilityOr404(c, d.resourceId);
        requirePermission(a, "facilities.book", r.scopePath);
        const plan = planSeries(c, d, title, rule);
        const occurrences = plan.items.map(({ o, p }) => ({
          date: o.date,
          start: o.start,
          end: o.end,
          bookable: !p.check.blocked,
          needsAcknowledgement: !p.check.blocked && p.check.needsAcknowledgement,
          reason: p.check.reason ?? null,
          quoteMinor: p.quote?.totalMinor ?? null,
        }));
        const ok = plan.items.filter(({ p }) => !p.check.blocked);
        return {
          label: labelOf(c, r),
          timeZone: c.timeZone,
          currency: ok.find(({ p }) => p.quote)?.p.quote?.currency ?? c.currency,
          occurrences,
          bookable: ok.length,
          clashes: plan.items.length - ok.length,
          totalMinor: ok.reduce((sum, { p }) => sum + (p.quote?.totalMinor ?? 0), 0),
          depositMinor: ok.length ? plan.depositMinor : 0,
        };
      });
    }),
);

// --- write ------------------------------------------------------------------------------------

/**
 * Book a recurring hire: one booking per occurrence, all or (with `skipClashes`) every one that
 * fits. The deposit is taken once, with the first occurrence. `facilities.book`.
 */
export const createFacilityHireSeries = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/facilities/series" },
  async (
    req: HireSeriesDraftWire & {
      idempotencyKey: Header<"Idempotency-Key">;
      /** Leave out the occurrences that clash instead of refusing the whole series. */
      skipClashes: boolean;
      acknowledgeWarnings: boolean;
    },
  ): Promise<HireSeriesViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      requirePermission(a, "facilities.book", null);
      const { idempotencyKey, skipClashes, acknowledgeWarnings, ...d } = req;
      const title = checkSeriesDraft(d);
      const rule = ruleOf(d.rule);
      const customer = await resolveCustomer(d.customer, a, "console");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createFacilityHireSeries",
          key: idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            await lock(em, a.tenantID);
            const zone = (await loadCtx(em, a, new Date(), new Date())).timeZone;
            const span = ruleSpan(rule, zone);
            const c = await loadCtx(em, a, span.from, span.to);
            const r = facilityOr404(c, d.resourceId);
            requirePermission(a, "facilities.book", r.scopePath);
            const plan = planSeries(c, d, title, rule);
            const skipped: string[] = [];
            const fits = plan.items.filter(({ o, p }) => {
              if (!p.check.blocked) return true;
              if (!skipClashes)
                throw coded.failedPrecondition(
                  "facilities_series_failed_precondition",
                  `${o.date}: ${p.check.reason ?? "this space can't be booked then"}`,
                );
              skipped.push(o.date);
              return false;
            });
            if (!fits.length)
              throw coded.failedPrecondition(
                "facilities_every_date_in_this_series_clashes_nothing",
                "every date in this series clashes — nothing to book",
              );
            const warned = fits.find(({ p }) => p.check.needsAcknowledgement);
            if (warned && !acknowledgeWarnings)
              throw coded.failedPrecondition(
                "facilities_confirm_to_book_anyway",
                `confirm to book anyway: ${warned.o.date}: ${warned.p.check.reason}`,
              );
            // An outside hirer's contact is kept 24 months after the hire (hire-contact-retention.ts).
            if (customer.kind === "external") await noteHirerTenant(em);
            const now = new Date();
            const series = em.create(HireSeriesRow, {
              id: newPublicId("hireSeries"),
              tenantId: a.tenantID as never,
              scopeId: r.branchScopeId as never,
              scopePath: r.scopePath,
              resourceId: r.id as never,
              title,
              status: "active",
              rule,
              headcount: d.headcount,
              customerKind: customer.kind,
              customerUserId: (customer.userId ?? null) as never,
              customerName: customer.name,
              customerEmail: customer.email,
              customerPhone: customer.phone,
              depositMinor: plan.depositMinor,
              currency: fits.find(({ p }) => p.quote)?.p.quote?.currency ?? c.currency,
              skippedDates: skipped,
              createdBy: a.userID as never,
              createdAt: now,
              cancelledAt: null,
              cancelReason: null,
              version: 1,
            });
            const rows = fits.map(({ o, p }, i) => {
              // The series' one deposit rides on its first occurrence.
              const depositMinor = i === 0 ? plan.depositMinor : 0;
              const awaitsPayment =
                customer.kind === "member" && !!p.quote && p.quote.totalMinor + depositMinor > 0;
              return em.create(BookingRow, {
                id: newPublicId("facilityBooking"),
                tenantId: a.tenantID as never,
                scopeId: r.branchScopeId as never,
                scopePath: r.scopePath,
                resourceId: r.id as never,
                kind: "hire",
                status: initialBookingStatus("hire", awaitsPayment),
                title,
                startsAt: new Date(o.start),
                endsAt: new Date(o.end),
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
                source: "console",
                createdBy: a.userID as never,
                createdAt: now,
                cancelledAt: null,
                cancelReason: null,
                version: 1,
                seriesId: series.id as never,
                depositMinor,
                depositStatus: depositMinor > 0 ? (awaitsPayment ? "pending" : "held") : "none",
                depositSettledAt: null,
                depositSettledBy: null,
                depositNote: null,
              });
            });
            await em.flush();
            return { series, rows, label: labelOf(c, r), view: seriesView(c, series, rows, a) };
          });
          for (const row of out.rows) await afterCreate(a, row, out.label);
          await recordAudit(a, a.tenantID, {
            action: "facility_hire_series.created",
            scopePath: out.series.scopePath,
            target: {
              type: "facility_hire_series",
              id: out.series.id,
              label: `${out.label} · ${out.series.title}`,
            },
            changes: [
              { field: "rule", after: out.series.rule, class: "public" },
              { field: "occurrences", after: out.rows.length, class: "public" },
              { field: "skipped", after: out.series.skippedDates.length, class: "public" },
              { field: "customer", after: out.series.customerKind, class: "internal" },
              { field: "depositMinor", after: out.series.depositMinor, class: "public" },
            ],
            idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                out.series.scopePath,
                "facility_hire_series",
                out.series.id,
                "create",
              ),
            ),
          );
          return out.view;
        },
      );
    }),
);

/**
 * Skip one occurrence of a recurring hire (the rest stand). A paid occurrence is refunded from
 * its order first; the occurrence carrying an unpaid deposit can't be skipped on its own.
 * `facilities.book`.
 */
export const skipFacilityHireOccurrence = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/series/:seriesId/occurrences/:bookingId/skip",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    seriesId: string;
    bookingId: string;
    reason: string;
  }): Promise<HireSeriesViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      const reason = (req.reason ?? "").trim();
      if (!reason)
        throw coded.invalidArgument(
          "facilities_give_reason_hirer_sees",
          "give a reason — the hirer sees it",
        );
      if (reason.length > 300)
        throw coded.invalidArgument(
          "facilities_keep_reason_under_300_characters",
          "keep the reason under 300 characters",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "skipFacilityHireOccurrence",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const s = await seriesOr404(em, a, req.seriesId);
            requirePermission(a, "facilities.book", s.scopePath);
            const rows = await em.find(BookingRow, { seriesId: s.id as never });
            const b = rows.find((x) => x.id === req.bookingId);
            if (!b) throw coded.notFound("facilities_occurrence_not_found", "occurrence not found");
            if (b.depositStatus === "pending")
              throw coded.failedPrecondition(
                "facilities_this_occurrence_carries_unpaid_deposit_cancel_series",
                "this occurrence carries the unpaid deposit — cancel the series instead",
              );
            const changed = cancelRow(b, reason);
            if (changed) s.version += 1;
            await em.flush();
            const c = await loadCtx(em, a, b.startsAt, b.endsAt);
            return { s, b, changed, view: seriesView(c, s, rows, a) };
          });
          if (out.changed) {
            await publishOccupancy(a, [out.b]);
            await afterCancel(a, out.b, reason);
            await recordAudit(a, a.tenantID, {
              action: "facility_hire_series.occurrence_skipped",
              scopePath: out.s.scopePath,
              target: { type: "facility_hire_series", id: out.s.id, label: out.s.title },
              changes: [
                { field: "bookingId", after: out.b.id, class: "internal" },
                { field: "start", after: out.b.startsAt.toISOString(), class: "public" },
              ],
              reason,
              dedupeKey: `facility_hire_series.occurrence_skipped:${out.b.id}`,
            });
            await announce(
              recordChanged.publish(
                recordChange(
                  a.tenantID,
                  out.s.scopePath,
                  "facility_hire_series",
                  out.s.id,
                  "update",
                ),
              ),
            );
          }
          return out.view;
        },
      );
    }),
);

/**
 * Cancel a recurring hire: every occurrence that hasn't started and isn't paid is cancelled
 * (its unpaid order is voided); paid ones stay to be refunded from their orders. A held deposit
 * can be settled at once after that. `facilities.book`.
 */
export const cancelFacilityHireSeries = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/series/:seriesId/cancel",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    seriesId: string;
    reason: string;
  }): Promise<{ series: HireSeriesViewWire; cancelled: number; leftPaid: number }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      const reason = (req.reason ?? "").trim();
      if (!reason)
        throw coded.invalidArgument(
          "facilities_give_reason_hirer_sees",
          "give a reason — the hirer sees it",
        );
      if (reason.length > 300)
        throw coded.invalidArgument(
          "facilities_keep_reason_under_300_characters",
          "keep the reason under 300 characters",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelFacilityHireSeries",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const s = await seriesOr404(em, a, req.seriesId);
            requirePermission(a, "facilities.book", s.scopePath);
            const rows = await em.find(BookingRow, { seriesId: s.id as never });
            const now = new Date();
            const cancelled: Booking[] = [];
            let leftPaid = 0;
            for (const b of rows) {
              if (b.status === "cancelled" || b.startsAt.getTime() <= now.getTime()) continue;
              if (b.orderId && b.orderPaid) {
                leftPaid += 1;
                continue;
              }
              if (cancelRow(b, reason)) cancelled.push(b);
            }
            const wasActive = s.status === "active";
            if (wasActive) {
              s.status = "cancelled";
              s.cancelledAt = now;
              s.cancelReason = reason;
              s.version += 1;
            }
            await em.flush();
            const c = await loadCtx(em, a, now, now);
            return { s, cancelled, leftPaid, wasActive, view: seriesView(c, s, rows, a) };
          });
          if (out.cancelled.length) await publishOccupancy(a, out.cancelled);
          for (const b of out.cancelled) await afterCancel(a, b, reason);
          if (out.wasActive || out.cancelled.length) {
            await recordAudit(a, a.tenantID, {
              action: "facility_hire_series.cancelled",
              scopePath: out.s.scopePath,
              target: { type: "facility_hire_series", id: out.s.id, label: out.s.title },
              changes: [
                { field: "status", after: "cancelled", class: "public" },
                { field: "cancelled", after: out.cancelled.length, class: "public" },
                { field: "leftPaid", after: out.leftPaid, class: "public" },
              ],
              reason,
              dedupeKey: `facility_hire_series.cancelled:${out.s.id}`,
            });
            await announce(
              recordChanged.publish(
                recordChange(
                  a.tenantID,
                  out.s.scopePath,
                  "facility_hire_series",
                  out.s.id,
                  "archive",
                ),
              ),
            );
          }
          return { series: out.view, cancelled: out.cancelled.length, leftPaid: out.leftPaid };
        },
      );
    }),
);

// --- deposits ---------------------------------------------------------------------------------

async function setDeposit(
  a: Caller,
  bookingId: string,
  apply: (b: Booking, em: EntityManager) => Promise<void> | void,
) {
  const orm = await getOrm();
  return withTenant(orm, a, async (em) => {
    await lock(em, a.tenantID);
    const b = await em.findOne(BookingRow, { id: bookingId as never });
    if (!b || !inGrants(a, b.scopePath))
      throw coded.notFound("facilities_booking_not_found", "booking not found");
    requirePermission(a, "facilities.manage", b.scopePath);
    await apply(b, em);
    await em.flush();
    const c = await loadCtx(em, a, b.startsAt, b.endsAt);
    return { b, view: bookingView(c, b, a) };
  });
}

/** The guest invoice a booking was paid on through a package quote's pay link (`hire-quote:<quoteId>`), or null. */
async function packageInvoiceRef(a: Caller, bookingId: string): Promise<string | null> {
  const orm = await getOrm();
  const sale = await withTenant(orm, a, (em) => em.findOne(HirePackageSaleRow, { bookingId }));
  return sale?.state === "paid" ? `hire-quote:${sale.quoteId}` : null;
}

/**
 * Settle a hire's refundable deposit after the hire ended (for a recurring hire: after its last
 * live occurrence): `release` gives it back — a wallet refund of the deposit line when it was
 * charged on an order — and `keep` records why the academy keeps it. `facilities.manage`.
 */
export const settleFacilityDeposit = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/bookings/:bookingId/deposit",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    bookingId: string;
    /** release | keep */
    decision: string;
    /** Required to keep; the hirer sees it. */
    reason: string;
  }): Promise<BookingViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      requirePermission(a, "facilities.manage", null);
      if (req.decision !== "release" && req.decision !== "keep")
        throw coded.invalidArgument(
          "facilities_decision_is_release_keep",
          "decision is release | keep",
        );
      const decision = req.decision as DepositDecision;
      const reason = (req.reason ?? "").trim();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "settleFacilityDeposit",
          key: req.idempotencyKey,
        },
        async () => {
          // 1. Mark it settled under the booking lock, so a second decision can't race this one.
          const { b, view } = await setDeposit(a, req.bookingId, async (booking, em) => {
            let lastEnd = booking.endsAt;
            let cancelled = booking.status === "cancelled";
            if (booking.seriesId) {
              const live = await em.find(BookingRow, {
                seriesId: booking.seriesId,
                status: { $ne: "cancelled" },
              });
              cancelled = live.length === 0;
              for (const x of live) if (x.endsAt > lastEnd) lastEnd = x.endsAt;
            }
            const blocker = depositDecisionBlocker(
              {
                status: booking.depositStatus as DepositStatus,
                lastEnd: lastEnd.toISOString() as Iso,
                cancelled,
              },
              decision,
              reason,
              new Date(),
            );
            if (blocker)
              throw coded.failedPrecondition("facilities_series_failed_precondition", blocker);
            booking.depositStatus = decision === "release" ? "released" : "kept";
            booking.depositSettledAt = new Date();
            booking.depositSettledBy = a.userID as never;
            booking.depositNote = reason || null;
            booking.version += 1;
          });
          // 2. A deposit charged on a paid order goes back through commerce (idempotent per
          //    booking). If that fails the deposit is held again, so it can be retried.
          let refundedMinor = 0;
          if (decision === "release" && b.orderId && b.orderPaid) {
            // A hire sold through a package quote's pay link (ACA-1498) was paid on the quote's guest invoice: its
            // deposit line is refunded from that invoice, the way it was paid (never to a wallet).
            const paidRef = await packageInvoiceRef(a, b.id);
            try {
              const out = await commerce.releaseBookingDeposit({
                bookingId: b.id,
                note: reason || `Deposit released · ${b.title}`,
                ...(paidRef ? { externalRef: paidRef } : {}),
              });
              refundedMinor = out.amountMinor;
            } catch (err) {
              await setDeposit(a, b.id, (row) => {
                if (row.depositStatus !== "released") return;
                row.depositStatus = "held";
                row.depositSettledAt = null;
                row.depositSettledBy = null;
                row.depositNote = null;
                row.version += 1;
              });
              throw err;
            }
          }
          await recordAudit(a, a.tenantID, {
            action: "facility_booking.deposit_settled",
            scopePath: b.scopePath,
            target: { type: "facility_booking", id: b.id, label: b.title },
            changes: [
              { field: "depositStatus", before: "held", after: b.depositStatus, class: "public" },
              { field: "depositMinor", after: b.depositMinor, class: "public" },
              { field: "refundedMinor", after: refundedMinor, class: "public" },
            ],
            reason: reason || null,
            dedupeKey: `facility_booking.deposit_settled:${b.id}`,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, b.scopePath, "facility_booking", b.id, "update"),
            ),
          );
          return view;
        },
      );
    }),
);
