import { newPublicId } from "@academorix/db";
import { AI_TOOL_PERMISSION } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { authAs } from "#lib/testing";
import { Handles } from "../../chat/functions/handles.function";
import { AGENT_TOOL_NAMES } from "../functions/names.function";
import { venueTools } from "../functions/venue.function";
import {
  MAX_BOOKING_FACTS,
  NO_FACILITIES_ACCESS,
  bookingFacts,
  occupancyFacts,
  percentUsed,
  windowOf,
  type BookingLike,
} from "../functions/venue-rule.function";

/*
 * The venue tools (ACA-1512): no facilities data without `facilities.view`, and the model's view
 * of a booking or of occupancy carries no person — no customer name, contact, user id, free-text
 * title or record id.
 */

const booking = {
  id: "fbk_secret",
  resourceId: "res_secret",
  kind: "hire",
  status: "confirmed",
  title: "Birthday party for Sami Example",
  start: "2026-11-28T15:00:00.000Z",
  end: "2026-11-28T17:00:00.000Z",
  headcount: 18,
  customer: {
    kind: "public",
    name: "Layla Example",
    email: "layla@example.com",
    phone: "+971500000000",
    userId: "usr_secret",
  },
  orderId: "ord_secret",
  orderNumber: "A-1001",
  createdByUserId: "usr_staff",
  cancelReason: "Layla is ill",
  label: "Pitch 1",
  branchName: "Main branch",
  timeZone: "Asia/Dubai",
};

describe("venue_bookings / venue_occupancy facts (ACA-1512)", () => {
  it("a booking keeps its time, kind, status, space, branch, headcount and customer kind only", () => {
    const f = bookingFacts([booking as BookingLike]);
    expect(f).toEqual({
      bookings: [
        {
          start: booking.start,
          end: booking.end,
          timeZone: "Asia/Dubai",
          kind: "hire",
          status: "confirmed",
          space: "Pitch 1",
          branch: "Main branch",
          headcount: 18,
          customerKind: "public",
        },
      ],
      shown: 1,
      total: 1,
    });
    const text = JSON.stringify(f);
    for (const banned of [/Sami/, /Layla/, /@/, /\+971/, /usr_/, /fbk_/, /res_/, /ord_/, /A-1001/])
      expect(text, String(banned)).not.toMatch(banned);
  });

  it("caps what reaches the model and says how many there were", () => {
    const many = Array.from({ length: MAX_BOOKING_FACTS + 5 }, () => booking as BookingLike);
    const f = bookingFacts(many);
    expect(f.shown).toBe(MAX_BOOKING_FACTS);
    expect(f.total).toBe(MAX_BOOKING_FACTS + 5);
  });

  it("occupancy is minutes and whole percents, with no revenue", () => {
    const f = occupancyFacts({
      from: "2026-10-28T00:00:00.000Z",
      to: "2026-11-27T00:00:00.000Z",
      totals: {
        availableMinutes: 600,
        usedMinutes: 200,
        hireCount: 2,
        hireRevenueMinor: 50_000,
      } as never,
      rows: [
        {
          name: "Pitch 1",
          availableMinutes: 300,
          usedMinutes: 150,
          hireCount: 2,
          hireRevenueMinor: 50_000,
        } as never,
      ],
    });
    expect(f.totals.percentUsed).toBe(33);
    expect(f.spaces[0]).toEqual({
      space: "Pitch 1",
      usedMinutes: 150,
      availableMinutes: 300,
      percentUsed: 50,
      hireCount: 2,
    });
    expect(JSON.stringify(f)).not.toMatch(/revenue|50000/i);
    expect(percentUsed(1, 0)).toBe(0);
  });

  it("windows look ahead for bookings and back for occupancy", () => {
    const now = new Date("2026-11-27T10:00:00.000Z");
    expect(windowOf(now, 7, "ahead")).toEqual({
      from: "2026-11-27T10:00:00.000Z",
      to: "2026-12-04T10:00:00.000Z",
    });
    expect(windowOf(now, 30, "back").to).toBe("2026-11-27T10:00:00.000Z");
  });

  it("the tools are registered, read-only, staff-only and mapped to an AI permission", () => {
    for (const n of ["venue_bookings", "venue_occupancy"]) {
      expect(AGENT_TOOL_NAMES).toContain(n);
      expect(AI_TOOL_PERMISSION[n]).toBe("schedule.read");
    }
    const tools = venueTools({
      ...authAs({ tenantID: newPublicId("tenant") }),
      tenantID: newPublicId("tenant"),
    } as never);
    for (const t of tools) {
      expect(t.kind).toBe("read");
      expect(t.audiences).toEqual(["staff"]);
    }
  });

  it("without facilities.view nothing is read: one stable refusal", async () => {
    const tenantID = newPublicId("tenant");
    const noGrant = { ...authAs({ tenantID }), tenantID, userID: newPublicId("user") };
    const ctx = { handles: new Handles([]), locale: "en" };
    for (const t of venueTools(noGrant as never))
      await expect(t.run({}, ctx)).rejects.toMatchObject({
        code: "permission_denied",
        message: NO_FACILITIES_ACCESS,
      });
  });
});
