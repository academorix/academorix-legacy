/* oxlint-disable vitest/no-standalone-expect -- every case below runs inside an it() that tenantIsolationSuite registers. */
import { expect } from "vitest";
import { fromPublicId, newPublicId } from "@academorix/db";
import { facilities } from "~encore/clients";

import { idem } from "../../lib/testing";
import { tenantIsolationSuite } from "../../lib/testing/isolation";
import { at, dayFromNow, opsWorld, type OpsWorld } from "../scheduling/test-world";
import { BlockRow, BookingRow, ProfileRow } from "./entities";
import { getOrm } from "./orm";

/*
 * The same cases as isolation.test.ts, written with tenantIsolationSuite (lib/testing/isolation.ts).
 * Tenant B gets not_found / zero rows for tenant A's facility profiles, bookings and blocks; RLS
 * is fail-closed. Once this file has run green next to the old one, the old file is removed in
 * facilities' own pull request.
 */
interface Seeded {
  bookingA: string;
  blockA: string;
}

tenantIsolationSuite<OpsWorld, Seeded>({
  name: "facilities (suite)",
  orm: getOrm,

  setup: async () => {
    const A = await opsWorld("facsa");
    const B = await opsWorld("facsb");
    await facilities.updateFacility(
      {
        idempotencyKey: idem(),
        resourceId: A.resources.pitch1,
        version: 0,
        notes: "Floodlights on a timer",
      },
      { authData: A.owner },
    );
    const booking = await facilities.createFacilityBooking(
      {
        idempotencyKey: idem(),
        acknowledgeWarnings: false,
        resourceId: A.resources.pitch2,
        kind: "hire",
        title: "Birthday kickabout",
        start: at(3, "09:00").toISOString(),
        end: at(3, "10:00").toISOString(),
        headcount: 12,
        customer: {
          kind: "external",
          name: "Gulf Corporate League",
          email: "bookings@gcl.example",
        },
      },
      { authData: A.owner },
    );
    const block = await facilities.addFacilityBlock(
      {
        idempotencyKey: idem(),
        resourceId: A.resources.pitch1,
        kind: "maintenance",
        reason: "Re-turf",
        start: at(6, "09:00").toISOString(),
        end: at(6, "12:00").toISOString(),
      },
      { authData: A.owner },
    );
    return { A, B, data: { bookingA: booking.id, blockA: block.block!.id } };
  },

  checks: [
    {
      title: "list: B's staff see none of A's spaces, bookings or blocks",
      run: async ({ A, B, data }) => {
        const mine = await facilities.facilities({}, { authData: A.owner });
        expect(
          mine.facilities
            .find((f) => f.resource.id === A.resources.pitch1)
            ?.blocks.map((b) => b.id),
        ).toContain(data.blockA);
        const theirs = await facilities.facilities({}, { authData: B.owner });
        const ids = theirs.facilities.map((f) => f.resource.id);
        expect(ids).not.toContain(A.resources.pitch1);
        expect(theirs.facilities.flatMap((f) => f.blocks.map((b) => b.id))).not.toContain(
          data.blockA,
        );
        const day = await facilities.facilityDay(
          { date: at(3, "09:00").toISOString().slice(0, 10) },
          { authData: B.owner },
        );
        expect(JSON.stringify(day)).not.toContain(data.bookingA);
      },
    },
    {
      title: "get: B listing bookings never sees A's",
      run: async ({ A, B, data }) => {
        const window = { from: at(0, "00:00").toISOString(), to: at(10, "00:00").toISOString() };
        const mine = await facilities.facilityBookings(window, { authData: A.owner });
        expect(mine.items.map((b) => b.id)).toContain(data.bookingA);
        const theirs = await facilities.facilityBookings(window, { authData: B.owner });
        expect(theirs.items.map((b) => b.id)).not.toContain(data.bookingA);
      },
    },
    {
      title: "recurring hires and deposits (row 2.34): B never sees or changes A's",
      run: async ({ A, B, data }) => {
        const day = dayFromNow(12);
        const series = await facilities.createFacilityHireSeries(
          {
            idempotencyKey: idem(),
            resourceId: A.resources.pitch2,
            title: "Weekly five-a-side",
            headcount: 10,
            customer: { kind: "external", name: "Gulf Corporate League" },
            rule: {
              weekdays: [0, 1, 2, 3, 4, 5, 6],
              from: "07:00",
              to: "07:30",
              firstDate: day,
              lastDate: day,
              everyWeeks: 1,
            },
            skipClashes: true,
            acknowledgeWarnings: true,
          },
          { authData: A.owner },
        );
        const occurrence = series.occurrences[0]!.id;
        expect(
          (await facilities.facilityHireSeries({}, { authData: B.owner })).items.map((s) => s.id),
        ).not.toContain(series.id);
        await expect(
          facilities.skipFacilityHireOccurrence(
            { idempotencyKey: idem(), seriesId: series.id, bookingId: occurrence, reason: "No" },
            { authData: B.owner },
          ),
        ).rejects.toMatchObject({ code: "not_found" });
        await expect(
          facilities.cancelFacilityHireSeries(
            { idempotencyKey: idem(), seriesId: series.id, reason: "No" },
            { authData: B.owner },
          ),
        ).rejects.toMatchObject({ code: "not_found" });
        await expect(
          facilities.settleFacilityDeposit(
            { idempotencyKey: idem(), bookingId: data.bookingA, decision: "release", reason: "" },
            { authData: B.owner },
          ),
        ).rejects.toMatchObject({ code: "not_found" });
        const still = await facilities.facilityHireSeries({}, { authData: A.owner });
        expect(still.items.find((s) => s.id === series.id)?.status).toBe("active");
      },
    },
  ],

  notFound: [
    {
      title: "update: B changing A's facility is not_found",
      calls: [
        ({ A, B }) =>
          facilities.updateFacility(
            { idempotencyKey: idem(), resourceId: A.resources.pitch1, version: 1, notes: "Hacked" },
            { authData: B.owner },
          ),
      ],
    },
    {
      title: "block: B adding / removing a block on A's facility is not_found",
      calls: [
        ({ A, B }) =>
          facilities.addFacilityBlock(
            {
              idempotencyKey: idem(),
              resourceId: A.resources.pitch1,
              kind: "blackout",
              reason: "x",
              start: at(8, "09:00").toISOString(),
              end: at(8, "10:00").toISOString(),
            },
            { authData: B.owner },
          ),
        ({ B, data }) =>
          facilities.removeFacilityBlock(
            { idempotencyKey: idem(), blockId: data.blockA },
            { authData: B.owner },
          ),
      ],
    },
    {
      title: "delete (cancel): B cancelling A's booking is not_found",
      calls: [
        ({ B, data }) =>
          facilities.cancelFacilityBooking(
            { idempotencyKey: idem(), bookingId: data.bookingA, reason: "nope" },
            { authData: B.owner },
          ),
      ],
    },
  ],

  rows: {
    count: async (em) => ({
      profiles: await em.count(ProfileRow, {}),
      blocks: await em.count(BlockRow, {}),
      bookings: await em.count(BookingRow, {}),
    }),
  },

  failClosed: {
    tables: ["facility_profiles", "facility_blocks", "facility_bookings", "facility_hire_series"],
  },

  ormGuard: { query: (em) => em.find(BookingRow, {}) },

  withCheck: {
    insert: (em, { A, B }) =>
      em.execute(
        `INSERT INTO facility_blocks (id, tenant_id, scope_id, scope_path, resource_id, kind, reason, starts_at, ends_at, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, 'blackout', 'x', now(), now() + interval '1 hour', ?, now())`,
        [
          fromPublicId("facilityBlock", newPublicId("facilityBlock")),
          fromPublicId("tenant", A.tenantId),
          fromPublicId("scope", newPublicId("scope")),
          A.branch.path,
          fromPublicId("resource", A.resources.pitch1),
          fromPublicId("user", B.owner.userID),
        ],
      ),
  },
});
