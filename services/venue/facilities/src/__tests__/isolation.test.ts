import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { config, facilities } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import {
  at,
  dayFromNow,
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { downtown } from "@academorix/venue";

import {
  BlockRow,
  BookingRow,
  HireExtraRow,
  HireQuoteRow,
  HireTermsRow,
  PlannedCameraRow,
  ProfileRow,
  VenueModelRow,
  VenueVersionRow,
} from "../database/entities/entities";
import { giveEntity } from "./testing";
import { getOrm } from "../database/orm";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's facility profiles,
 * bookings and blocks; RLS is fail-closed.
 */
describe("facilities isolation", () => {
  let A: OpsWorld;
  let B: OpsWorld;
  let bookingA: string;
  let blockA: string;

  beforeAll(async () => {
    A = await opsWorld("faca");
    B = await opsWorld("facb");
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
    bookingA = booking.id;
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
    blockA = block.block!.id;
  });

  it("list: B's staff see none of A's spaces, bookings or blocks", async () => {
    const mine = await facilities.facilities({}, { authData: A.owner });
    expect(
      mine.facilities.find((f) => f.resource.id === A.resources.pitch1)?.blocks.map((b) => b.id),
    ).toContain(blockA);
    const theirs = await facilities.facilities({}, { authData: B.owner });
    const ids = theirs.facilities.map((f) => f.resource.id);
    expect(ids).not.toContain(A.resources.pitch1);
    expect(theirs.facilities.flatMap((f) => f.blocks.map((b) => b.id))).not.toContain(blockA);
    const day = await facilities.facilityDay(
      { date: at(3, "09:00").toISOString().slice(0, 10) },
      { authData: B.owner },
    );
    expect(JSON.stringify(day)).not.toContain(bookingA);
  });

  it("get: B listing bookings never sees A's", async () => {
    const window = { from: at(0, "00:00").toISOString(), to: at(10, "00:00").toISOString() };
    const mine = await facilities.facilityBookings(window, { authData: A.owner });
    expect(mine.items.map((b) => b.id)).toContain(bookingA);
    const theirs = await facilities.facilityBookings(window, { authData: B.owner });
    expect(theirs.items.map((b) => b.id)).not.toContain(bookingA);
  });

  it("update: B changing A's facility is not_found", async () => {
    await expect(
      facilities.updateFacility(
        {
          idempotencyKey: idem(),
          resourceId: A.resources.pitch1,
          version: 1,
          notes: "Hacked",
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("block: B adding / removing a block on A's facility is not_found", async () => {
    await expect(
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
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      facilities.removeFacilityBlock(
        { idempotencyKey: idem(), blockId: blockA },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("delete (cancel): B cancelling A's booking is not_found", async () => {
    await expect(
      facilities.cancelFacilityBooking(
        { idempotencyKey: idem(), bookingId: bookingA, reason: "nope" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) sees A's rows, withTenant(B) sees none", async () => {
    const orm = await getOrm();
    const count = (w: OpsWorld) =>
      withTenant(orm, w.owner, async (em) => ({
        profiles: await em.count(ProfileRow, {}),
        blocks: await em.count(BlockRow, {}),
        bookings: await em.count(BookingRow, {}),
      }));
    const inA = await count(A);
    expect(inA.profiles).toBeGreaterThan(0);
    expect(inA.blocks).toBeGreaterThan(0);
    expect(inA.bookings).toBeGreaterThan(0);
    expect(await count(B)).toEqual({ profiles: 0, blocks: 0, bookings: 0 });
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT (SELECT COUNT(*) FROM facility_profiles) + (SELECT COUNT(*) FROM facility_blocks)
              + (SELECT COUNT(*) FROM facility_bookings)
              + (SELECT COUNT(*) FROM facility_hire_series)
              + (SELECT COUNT(*) FROM venue_models) + (SELECT COUNT(*) FROM venue_versions)
              + (SELECT COUNT(*) FROM venue_planned_cameras) AS n`,
      ),
    );
    expect(Number(n[0]!.n)).toBe(0);
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(BookingRow, {})).rejects.toThrow(/tenant/);
  });

  it("tenant B cannot insert a block for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, B.owner, (em) =>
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
      ),
    ).rejects.toThrow();
  });

  it("recurring hires and deposits (row 2.34): B never sees or changes A's", async () => {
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
        { idempotencyKey: idem(), bookingId: bookingA, decision: "release", reason: "" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const still = await facilities.facilityHireSeries({}, { authData: A.owner });
    expect(still.items.find((s) => s.id === series.id)?.status).toBe("active");
  });

  it("venue shape (ADR 0058, D6): B can never read, list, draft, publish, restore or count A's venue", async () => {
    const venueId = A.resources.venue;
    const saved = await facilities.saveVenueDraft(
      { idempotencyKey: idem(), venueId, draftVersion: 0, model: downtown },
      { authData: A.owner },
    );
    await facilities.publishVenue(
      { idempotencyKey: idem(), venueId, draftVersion: saved.draftVersion },
      { authData: A.owner },
    );
    expect(
      (await facilities.venues({ authData: B.owner })).venues.map((v) => v.venueId),
    ).not.toContain(venueId);
    for (const call of [
      () => facilities.venueModel({ venueId }, { authData: B.owner }),
      () => facilities.venueModel({ venueId, draft: true }, { authData: B.owner }),
      () => facilities.venueVersions({ venueId }, { authData: B.owner }),
      () =>
        facilities.saveVenueDraft(
          { idempotencyKey: idem(), venueId, draftVersion: saved.draftVersion, model: downtown },
          { authData: B.owner },
        ),
      () =>
        facilities.publishVenue(
          { idempotencyKey: idem(), venueId, draftVersion: saved.draftVersion },
          { authData: B.owner },
        ),
      () =>
        facilities.restoreVenueVersion(
          { idempotencyKey: idem(), venueId, version: 1 },
          { authData: B.owner },
        ),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
    // A's own venue is unchanged by B's attempts
    expect((await facilities.venueModel({ venueId }, { authData: A.owner })).publishedVersion).toBe(
      1,
    );
    const orm = await getOrm();
    const count = (w: OpsWorld) =>
      withTenant(orm, w.owner, async (em) => ({
        models: await em.count(VenueModelRow, {}),
        versions: await em.count(VenueVersionRow, {}),
      }));
    expect(await count(A)).toEqual({ models: 1, versions: 1 });
    expect(await count(B)).toEqual({ models: 0, versions: 0 });
  });

  it("venue writes with a draft version (ADR 0058): B's restore, publish and save with A's version numbers change nothing of A's", async () => {
    const venueId = A.resources.venue;
    const before = await facilities.venueModel({ venueId, draft: true }, { authData: A.owner });
    for (const call of [
      () =>
        facilities.restoreVenueVersion(
          { idempotencyKey: idem(), venueId, version: 1, draftVersion: before.draftVersion },
          { authData: B.owner },
        ),
      () =>
        facilities.publishVenue(
          { idempotencyKey: idem(), venueId, draftVersion: before.draftVersion, note: "x" },
          { authData: B.owner },
        ),
      () =>
        facilities.saveVenueDraft(
          { idempotencyKey: idem(), venueId, draftVersion: before.draftVersion, model: downtown },
          { authData: B.owner },
        ),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
    const after = await facilities.venueModel({ venueId, draft: true }, { authData: A.owner });
    expect([after.draftVersion, after.publishedVersion, after.updatedAt]).toEqual([
      before.draftVersion,
      before.publishedVersion,
      before.updatedAt,
    ]);
  });

  it("venue live (Venue in 3D, L1): B gets not_found for A's venue, with or without a time", async () => {
    const venueId = A.resources.venue;
    const mine = await facilities.venueLive({ venueId }, { authData: A.owner });
    expect(mine.venueId).toBe(venueId);
    for (const call of [
      () => facilities.venueLive({ venueId }, { authData: B.owner }),
      () => facilities.venueLive({ venueId, at: new Date().toISOString() }, { authData: B.owner }),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
  });

  it("hire income (wave 6, flag on for both): B can never read, change or count A's terms and extras", async () => {
    const operator: AuthData = {
      ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
      secondFactor: "totp",
    };
    for (const w of [A, B])
      await config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId: w.tenantId,
          key: "facilities.hireIncome",
          value: true,
          reason: "test",
        },
        { authData: operator },
      );
    const spaceId = A.resources.pitch1;
    await facilities.setHireTerms(
      {
        idempotencyKey: idem(),
        spaceId,
        version: 0,
        ending: "quote",
        minMinutes: 60,
        leadMinHours: 24,
        leadMaxDays: 60,
      },
      { authData: A.owner },
    );
    const extra = await facilities.createHireExtra(
      {
        idempotencyKey: idem(),
        name: "Goals",
        kind: "equipment",
        priceMinor: 4000,
        unit: "booking",
      },
      { authData: A.owner },
    );
    expect((await facilities.hireTerms({ authData: B.owner })).terms).toEqual([]);
    expect((await facilities.hireExtras({ authData: B.owner })).extras).toEqual([]);
    for (const call of [
      () =>
        facilities.setHireTerms(
          {
            idempotencyKey: idem(),
            spaceId,
            version: 1,
            ending: "contact",
            minMinutes: 60,
            leadMinHours: 24,
            leadMaxDays: 60,
          },
          { authData: B.owner },
        ),
      () =>
        facilities.setHireTermsOff(
          { idempotencyKey: idem(), spaceId, version: 1 },
          { authData: B.owner },
        ),
      () =>
        facilities.updateHireExtra(
          {
            idempotencyKey: idem(),
            extraId: extra.id,
            version: 1,
            name: "Hacked",
            kind: "equipment",
            priceMinor: 0,
            unit: "booking",
            spaceIds: [],
          },
          { authData: B.owner },
        ),
      () =>
        facilities.setHireExtraActive(
          { idempotencyKey: idem(), extraId: extra.id, version: 1, active: false },
          { authData: B.owner },
        ),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
    const orm = await getOrm();
    const count = (w: OpsWorld) =>
      withTenant(orm, w.owner, async (em) => ({
        terms: await em.count(HireTermsRow, {}),
        extras: await em.count(HireExtraRow, {}),
      }));
    expect(await count(A)).toEqual({ terms: 1, extras: 1 });
    expect(await count(B)).toEqual({ terms: 0, extras: 0 });
    expect(
      (await facilities.hireExtras({ authData: A.owner })).extras.find((e) => e.id === extra.id),
    ).toMatchObject({ name: "Goals", active: true, version: 1 });
  });

  it("hire quotes (wave 6, flag on for both): B can never list, read, change, replace or count A's quotes", async () => {
    const operator: AuthData = {
      ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
      secondFactor: "totp",
    };
    for (const w of [A, B])
      await config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId: w.tenantId,
          key: "facilities.hireIncome",
          value: true,
          reason: "test",
        },
        { authData: operator },
      );
    // a quote's VAT rate is the academy's own (its invoicing entity), so both academies need one
    await giveEntity(A, "2020-01-01");
    await giveEntity(B, "2020-01-01");
    const body = {
      kind: "sponsorship",
      lines: [{ name: "Banner", quantity: 1, unitMinor: 100_000 }],
      validUntil: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      minorsTakePart: false,
      hirerName: "Invented Sponsor",
      hirerEmail: "invented.sponsor@example.test",
    };
    const quote = await facilities.createHireQuote(
      { idempotencyKey: idem(), ...body },
      { authData: A.owner },
    );
    const sent = await facilities.setHireQuoteStatus(
      { idempotencyKey: idem(), quoteId: quote.id, version: quote.version, to: "sent" },
      { authData: A.owner },
    );
    expect((await facilities.hireQuotes({}, { authData: B.owner })).quotes).toEqual([]);
    for (const call of [
      () => facilities.hireQuote({ quoteId: quote.id }, { authData: B.owner }),
      () =>
        facilities.setHireQuoteStatus(
          { idempotencyKey: idem(), quoteId: quote.id, version: sent.version, to: "declined" },
          { authData: B.owner },
        ),
      () =>
        facilities.replaceHireQuote(
          { idempotencyKey: idem(), quoteId: quote.id, version: sent.version, ...body },
          { authData: B.owner },
        ),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
    const orm = await getOrm();
    const count = (w: OpsWorld) => withTenant(orm, w.owner, (em) => em.count(HireQuoteRow, {}));
    expect(await count(A)).toBe(1);
    expect(await count(B)).toBe(0);
    expect(await facilities.hireQuote({ quoteId: quote.id }, { authData: A.owner })).toMatchObject({
      status: "sent",
      version: sent.version,
      replacedBy: null,
    });
    // B's own series starts at 1, not after A's
    const mine = await facilities.createHireQuote(
      { idempotencyKey: idem(), ...body },
      { authData: B.owner },
    );
    expect(mine.number).toBe(quote.number);
  });

  it("camera plan (LV13, flag on for both): B can never read, add to, change, remove or count A's planned cameras; RLS fail-closed", async () => {
    const operator: AuthData = {
      ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
      secondFactor: "totp",
    };
    for (const w of [A, B])
      await config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId: w.tenantId,
          key: "facilities.cameraPlan",
          value: true,
          reason: "test",
        },
        { authData: operator },
      );
    const venueId = A.resources.venue;
    // a camera is planned on the published plan: publish A's venue again (the earlier venue tests may have changed it)
    const cur = await facilities.venueModel({ venueId, draft: true }, { authData: A.owner });
    const saved = await facilities.saveVenueDraft(
      { idempotencyKey: idem(), venueId, draftVersion: cur.draftVersion, model: downtown },
      { authData: A.owner },
    );
    await facilities.publishVenue(
      { idempotencyKey: idem(), venueId, draftVersion: saved.draftVersion },
      { authData: A.owner },
    );
    const camera = {
      name: "Pitch 1 north",
      spaceId: "pitch-1",
      x: 34,
      y: 2.4,
      heightM: 6,
      tiltDeg: 28,
      headingDeg: 180,
      lensDeg: 110,
      feed: "recorder",
      mountedOn: "North fence post",
    };
    const planned = await facilities.addPlannedCamera(
      { idempotencyKey: idem(), venueId, ...camera },
      { authData: A.owner },
    );
    for (const call of [
      () => facilities.venueCameraPlan({ venueId }, { authData: B.owner }),
      () =>
        facilities.addPlannedCamera(
          { idempotencyKey: idem(), venueId, ...camera, name: "Theirs" },
          { authData: B.owner },
        ),
      () =>
        facilities.updatePlannedCamera(
          { idempotencyKey: idem(), venueId, cameraId: planned.id, version: 1, ...camera, x: 1 },
          { authData: B.owner },
        ),
      () =>
        facilities.removePlannedCamera(
          { idempotencyKey: idem(), venueId, cameraId: planned.id, version: 1 },
          { authData: B.owner },
        ),
      // B's own venue never reaches A's camera
      () =>
        facilities.removePlannedCamera(
          { idempotencyKey: idem(), venueId: B.resources.venue, cameraId: planned.id, version: 1 },
          { authData: B.owner },
        ),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
    const orm = await getOrm();
    const count = (w: OpsWorld) => withTenant(orm, w.owner, (em) => em.count(PlannedCameraRow, {}));
    expect(await count(A)).toBe(1);
    expect(await count(B)).toBe(0);
    const unwrapped = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*) AS n FROM venue_planned_cameras`),
    );
    expect(unwrapped.map((r) => Number(r.n))).toEqual([0]);
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO venue_planned_cameras (id, tenant_id, scope_id, scope_path, venue_id, name, space_id, x_m, y_m,
             height_m, tilt_deg, heading_deg, lens_deg, feed, version, created_by, created_at, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?, 'x', 'pitch-1', 1, 1, 6, 28, 0, 110, 'phone', 1, ?, now(), ?, now())`,
          [
            fromPublicId("plannedCamera", newPublicId("plannedCamera")),
            fromPublicId("tenant", A.tenantId),
            fromPublicId("scope", newPublicId("scope")),
            A.branch.path,
            fromPublicId("resource", venueId),
            fromPublicId("user", B.owner.userID),
            fromPublicId("user", B.owner.userID),
          ],
        ),
      ),
    ).rejects.toThrow();
    expect(
      (await facilities.venueCameraPlan({ venueId }, { authData: A.owner })).cameras,
    ).toMatchObject([{ id: planned.id, x: 34, version: 1 }]);
  });
});
