import {
  addDays,
  blocksAffecting,
  effectiveHours,
  isFacility,
  openSpansOn,
  resourcesOverlap,
  utilisationReport,
  utilisationTotals,
  zonedWallToUtc,
} from "@academorix/domain";

import { can } from "../../lib/authz";
import { coded } from "../../lib/errors";
import type { ActionContext, ActionResult } from "../../lib/kit/action";
import { branchNameOf, DAY, depthOf, facilityView, labelOf, loadCtx } from "./context";
import { writeFacilitySettings } from "./settings";

/*
 * The handlers of the console endpoints the generator wraps (service.declaration.ts): the
 * generated api.ts does the session, the permission, the replay, the transaction and the audit
 * line; what is here is what the endpoint does inside the transaction. The two writes that announce
 * a live change (`updateFacility`, `subdivideFacility`) are in facility-writes.ts, by hand.
 */

/** Body of `facilities`: every space with inherited hours / pricing, blocks and upcoming bookings. */
export async function facilitiesHandler({ a, em }: ActionContext, req: { branchScopeId?: string }) {
  const now = new Date();
  const c = await loadCtx(em, a, now, new Date(now.getTime() + DAY));
  const list = c.resources
    .filter((r) => isFacility(r) && (!req.branchScopeId || r.branchScopeId === req.branchScopeId))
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
}

/** Input check of `setFacilitySettings`: the currency, after the permission and before the replay. */
export function prepareSetFacilitySettings(req: { currency?: string }): void {
  if (req.currency !== undefined && !/^[A-Z]{3}$/.test(req.currency))
    throw coded.invalidArgument(
      "facilities_currency_must_be_3_letter",
      "currency must be a 3-letter code",
    );
}

/** Body of `setFacilitySettings`: the academy switch for app booking and the billing currency. */
export async function setFacilitySettingsHandler(
  { a, em }: ActionContext,
  req: { publicBookingEnabled: boolean; currency?: string },
  _checked?: void,
): Promise<ActionResult<{ publicBookingEnabled: boolean; currency: string }>> {
  const out = await writeFacilitySettings(
    em,
    a.tenantID,
    {
      publicBookingEnabled: req.publicBookingEnabled,
      ...(req.currency ? { currency: req.currency } : {}),
    },
    a.userID,
  );
  return {
    out: { publicBookingEnabled: out.publicBookingEnabled, currency: out.currency },
    audit: {
      scopePath: a.grantedPaths[0] ?? "root",
      target: { type: "facility", id: "settings", label: "Facility settings" },
      changes: [
        { field: "publicBookingEnabled", after: out.publicBookingEnabled, class: "public" },
      ],
    },
  };
}

/** Input check of `facilityDay`: the date, after the permission and before the transaction. */
export function prepareFacilityDay(req: { date: string }): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.date))
    throw coded.invalidArgument("facilities_date_is_yyyy_mm_dd", "date is YYYY-MM-DD");
}

/** Body of `facilityDay`: open hours and everything on each space. */
export async function facilityDayHandler(
  { a, em }: ActionContext,
  req: { date: string; branchScopeId?: string },
  _checked?: void,
) {
  const probe = await loadCtx(
    em,
    a,
    new Date(`${req.date}T00:00:00Z`),
    new Date(`${req.date}T23:59:00Z`),
  );
  const tz = probe.timeZone;
  const dayStart = zonedWallToUtc(`${req.date}T00:00`, tz).toISOString();
  const dayEnd = zonedWallToUtc(`${addDays(req.date, 1)}T00:00`, tz).toISOString();
  const within = (s: { start: string; end: string }) => s.start < dayEnd && dayStart < s.end;
  const list = probe.resources.filter(
    (r) => isFacility(r) && (!req.branchScopeId || r.branchScopeId === req.branchScopeId),
  );
  return {
    date: req.date,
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
        req.date,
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

/** Input checks of `facilityUtilisation`: the range, after the permission and before the transaction. */
export function prepareFacilityUtilisation(req: { from: string; to: string }): void {
  if (req.to < req.from)
    throw coded.invalidArgument(
      "facilities_range_ends_before_it_starts",
      "the range ends before it starts",
    );
  if (Date.parse(req.to) - Date.parse(req.from) > 92 * DAY)
    throw coded.invalidArgument(
      "facilities_report_on_up_to_3_months",
      "report on up to 3 months at a time",
    );
}

/** Body of `facilityUtilisation`: utilisation with hire revenue over up to 3 months. */
export async function facilityUtilisationHandler(
  { a, em }: ActionContext,
  req: { from: string; to: string; branchScopeId?: string },
  _checked?: void,
) {
  const c = await loadCtx(
    em,
    a,
    new Date(`${req.from}T00:00:00Z`),
    new Date(`${addDays(req.to, 1)}T00:00:00Z`),
  );
  const rows = utilisationReport({
    resources: c.resources.filter(
      (r) => !req.branchScopeId || r.branchScopeId === req.branchScopeId,
    ),
    profiles: c.profiles,
    blocks: c.blocks,
    bookings: c.bookings,
    sessions: c.sessions,
    from: req.from,
    to: req.to,
    timeZone: c.timeZone,
  });
  return {
    from: req.from,
    to: req.to,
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
