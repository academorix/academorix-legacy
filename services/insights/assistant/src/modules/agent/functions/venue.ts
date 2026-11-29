import { facilities } from "~encore/clients";
import { z } from "zod";

import type { AuthData } from "../../../../../../lib/auth-data";
import { can } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";
import type { ReadTool } from "../../chat/functions/types";
import { NO_FACILITIES_ACCESS, bookingFacts, occupancyFacts, windowOf } from "./venue-rule";

/*
 * The venue tools (ACA-1512): read-only questions about the academy's facilities, answered from
 * facilities AS THE CALLER — the endpoints check `facilities.view` themselves, and the tool checks
 * it first so a caller without it gets one stable sentence and nothing is read. The model gets the
 * allow-lists of venue-rule.ts only: no customer name, contact, user id, free-text title or record
 * id. Nothing here writes; a change (book, hire, cancel) stays a screen in Facilities, where the
 * person confirms it by hand.
 */

type Caller = AuthData & { tenantID: string; userID: string };

const days = (max: number, dflt: number) => z.number().int().min(1).max(max).default(dflt);

function assertFacilitiesView(a: Caller): void {
  if (!can(a, "facilities.view", null))
    throw coded.permissionDenied("assistant_facilities_view_required", NO_FACILITIES_ACCESS);
}

export function venueTools(a: Caller, now: () => Date = () => new Date()): ReadTool[] {
  return [
    {
      kind: "read",
      name: "venue_bookings",
      description:
        "The academy's facility bookings over the next days (default 7, at most 14), optionally only one status (confirmed, pending, cancelled): for each its start and end with the time zone, kind, status, space, branch, headcount and the kind of customer. Never who booked. Quote times as given.",
      audiences: ["staff"],
      input: z
        .object({
          days: days(14, 7),
          status: z.enum(["confirmed", "pending", "cancelled"]).optional(),
        })
        .strict(),
      run: async (i) => {
        assertFacilitiesView(a);
        const q = z.object({ days: days(14, 7), status: z.string().optional() }).parse(i ?? {});
        const w = windowOf(now(), q.days, "ahead");
        const r = await facilities.facilityBookings(
          { from: w.from, to: w.to, ...(q.status ? { status: q.status } : {}) },
          { authData: a },
        );
        const model = { window: w, ...bookingFacts(r.items) };
        return { model, raw: model, records: model.shown };
      },
    },
    {
      kind: "read",
      name: "venue_occupancy",
      description:
        "How busy the academy's spaces were over the last days (default 30, at most 90): minutes used and available, the percent used per space and in total, and how many hires. Quote numbers exactly as given; never rank teams or people.",
      audiences: ["staff"],
      input: z.object({ days: days(90, 30) }).strict(),
      run: async (i) => {
        assertFacilitiesView(a);
        const q = z.object({ days: days(90, 30) }).parse(i ?? {});
        const w = windowOf(now(), q.days, "back");
        const r = await facilities.facilityUtilisation({ from: w.from, to: w.to }, { authData: a });
        const model = occupancyFacts(r);
        return { model, raw: model, records: model.spaces.length };
      },
    },
  ];
}
