import {
  addDays,
  effectivePricing,
  freeStarts,
  isFacility,
  publicRulesOf,
  quoteFacility,
  zonedWallToUtc,
} from "@academorix/domain";

import { coded } from "../../lib/errors";
import type { ActionContext } from "../../lib/kit/action";
import type { AuthData } from "../../lib/auth-data";
import { BookingRow } from "./entities";
import {
  bookingView,
  branchNameOf,
  checkCtx,
  facilityOr404,
  labelOf,
  loadCtx,
  requireMember,
} from "./context";
import type { PricingWire, QuoteWire } from "./wire";

/*
 * The handlers of the app endpoints the generator wraps (service.declaration.ts): what a family or an
 * adult athlete reads. The member check (`facilities.book_public`, its own refusal code) runs first,
 * after the session and before the connection is used.
 */

/** Check of `bookableFacilities`: the caller is an academy family. */
export function prepareBookable(a: AuthData): void {
  requireMember(a);
}

/** Body of `bookableFacilities`: spaces opted in to app booking, with their prices and rules. */
export async function bookableFacilitiesHandler({ a, em }: ActionContext, _checked?: void) {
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

/** Checks of `facilityAvailability`: the caller is an academy family, then the date. */
export function prepareFacilityAvailability(a: AuthData, req: { date: string }): void {
  requireMember(a);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.date))
    throw coded.invalidArgument("facilities_date_is_yyyy_mm_dd", "date is YYYY-MM-DD");
}

/** Body of `facilityAvailability`: free start times on a date for `minutes`, each with its quote. */
export async function facilityAvailabilityHandler(
  { a, em }: ActionContext,
  req: { resourceId: string; date: string; minutes: number },
  _checked?: void,
) {
  const probe = await loadCtx(
    em,
    a,
    new Date(`${req.date}T00:00:00Z`),
    new Date(`${addDays(req.date, 1)}T00:00:00Z`),
  );
  if (!probe.publicBookingEnabled) return { slots: [] };
  const r = facilityOr404(probe, req.resourceId);
  const rules = publicRulesOf(r.id, probe.profiles);
  const pricing = effectivePricing(r.id, probe.resources, probe.profiles).pricing;
  if (!rules.enabled || !pricing)
    throw coded.notFound("facilities_facility_not_found", "facility not found");
  const tz = probe.timeZone;
  const dayStart = zonedWallToUtc(`${req.date}T00:00`, tz).toISOString();
  const dayEnd = zonedWallToUtc(`${addDays(req.date, 1)}T00:00`, tz).toISOString();
  return {
    slots: freeStarts(r.id, dayStart, dayEnd, req.minutes, checkCtx(probe)).map((start) => {
      const end = new Date(Date.parse(start) + req.minutes * 60_000).toISOString();
      return { start, end, quote: quoteFacility(pricing, start, end, tz) as QuoteWire };
    }),
  };
}

/** Body of `myFacilityBookings`: the caller's own hires, newest first. */
export async function myFacilityBookingsHandler({ a, em }: ActionContext) {
  const rows = await em.find(
    BookingRow,
    { customerUserId: a.userID as never },
    { orderBy: { startsAt: "desc" }, limit: 100 },
  );
  const now = new Date();
  const c = await loadCtx(em, a, now, now);
  return { items: rows.map((b) => bookingView(c, b, a)) };
}
