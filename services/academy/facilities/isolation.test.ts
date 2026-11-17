/* oxlint-disable vitest/no-standalone-expect -- every case below runs inside an it() that tenantIsolationSuite registers. */
import { expect } from "vitest";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { downtown } from "@academorix/venue";
import { facilities } from "~encore/clients";

import { idem } from "../../lib/testing";
import { tenantIsolationSuite } from "../../lib/testing/isolation";
import { at, dayFromNow, opsWorld, type OpsWorld } from "../scheduling/test-world";
import { BlockRow, BookingRow, ProfileRow, VenueModelRow, VenueVersionRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Tenant isolation, written with tenantIsolationSuite (lib/testing/isolation.ts): tenant B gets
 * not_found / zero rows for tenant A's facility profiles, bookings, blocks, hire series and venue
 * models; RLS is fail-closed.
 */
interface Seeded {
  bookingA: string;
  blockA: string;
  /** The draft version A's venue was published from (A's venue is at published version 1). */
  venueDraftVersion: number;
}

tenantIsolationSuite<OpsWorld, Seeded>({
  name: "facilities",
  orm: getOrm,

  setup: async () => {
    const A = await opsWorld("faca");
    const B = await opsWorld("facb");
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
    const venueId = A.resources.venue;
    const saved = await facilities.saveVenueDraft(
      { idempotencyKey: idem(), venueId, draftVersion: 0, model: downtown },
      { authData: A.owner },
    );
    await facilities.publishVenue(
      { idempotencyKey: idem(), venueId, draftVersion: saved.draftVersion },
      { authData: A.owner },
    );
    return {
      A,
      B,
      data: {
        bookingA: booking.id,
        blockA: block.block!.id,
        venueDraftVersion: saved.draftVersion,
      },
    };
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
    {
      title: "venue shape (ADR 0058, D6): B's venue list never contains A's venue",
      run: async ({ A, B }) => {
        const venueId = A.resources.venue;
        expect(
          (await facilities.venues({ authData: B.owner })).venues.map((v) => v.venueId),
        ).not.toContain(venueId);
        expect(
          (await facilities.venues({ authData: A.owner })).venues.map((v) => v.venueId),
        ).toContain(venueId);
      },
    },
    {
      title: "venue live (Venue in 3D, L1): A reads its own live venue",
      run: async ({ A }) => {
        const venueId = A.resources.venue;
        const mine = await facilities.venueLive({ venueId }, { authData: A.owner });
        expect(mine.venueId).toBe(venueId);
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
    {
      title:
        "venue shape (ADR 0058, D6): B can never read, draft, publish, restore or count A's venue",
      calls: [
        ({ A, B }) => facilities.venueModel({ venueId: A.resources.venue }, { authData: B.owner }),
        ({ A, B }) =>
          facilities.venueModel({ venueId: A.resources.venue, draft: true }, { authData: B.owner }),
        ({ A, B }) =>
          facilities.venueVersions({ venueId: A.resources.venue }, { authData: B.owner }),
        ({ A, B, data }) =>
          facilities.saveVenueDraft(
            {
              idempotencyKey: idem(),
              venueId: A.resources.venue,
              draftVersion: data.venueDraftVersion,
              model: downtown,
            },
            { authData: B.owner },
          ),
        ({ A, B, data }) =>
          facilities.publishVenue(
            {
              idempotencyKey: idem(),
              venueId: A.resources.venue,
              draftVersion: data.venueDraftVersion,
            },
            { authData: B.owner },
          ),
        ({ A, B }) =>
          facilities.restoreVenueVersion(
            { idempotencyKey: idem(), venueId: A.resources.venue, version: 1 },
            { authData: B.owner },
          ),
      ],
      // A's own venue is unchanged by B's attempts, and the model and version rows stay tenant-scoped.
      after: async ({ A, B }) => {
        expect(
          (await facilities.venueModel({ venueId: A.resources.venue }, { authData: A.owner }))
            .publishedVersion,
        ).toBe(1);
        const orm = await getOrm();
        const count = (w: OpsWorld) =>
          withTenant(orm, { tenantID: w.tenantId }, async (em) => ({
            models: await em.count(VenueModelRow, {}),
            versions: await em.count(VenueVersionRow, {}),
          }));
        expect(await count(A)).toEqual({ models: 1, versions: 1 });
        expect(await count(B)).toEqual({ models: 0, versions: 0 });
      },
    },
    {
      title: "venue live (Venue in 3D, L1): B gets not_found for A's venue, with or without a time",
      calls: [
        ({ A, B }) => facilities.venueLive({ venueId: A.resources.venue }, { authData: B.owner }),
        ({ A, B }) =>
          facilities.venueLive(
            { venueId: A.resources.venue, at: new Date().toISOString() },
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
    tables: [
      "facility_profiles",
      "facility_blocks",
      "facility_bookings",
      "facility_hire_series",
      "venue_models",
      "venue_versions",
    ],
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
