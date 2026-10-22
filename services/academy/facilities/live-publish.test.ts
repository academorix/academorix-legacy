import { beforeAll, describe, expect, it, vi } from "vitest";
import { facilities } from "~encore/clients";

import { authAs, idem } from "../../lib/testing";
import { at, dayFromNow, oneOff, opsWorld, type OpsWorld } from "../scheduling/test-world";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";

/*
 * Live publish tests for facilities: each write publishes a record-changed v1 notice
 * (ids only) so console tables refresh live. Tests use vi.spyOn on recordChanged.publish
 * to verify the call.
 */

const PRICING = {
  currency: "AED",
  hourlyMinor: 20_000,
  peakHourlyMinor: 30_000,
  peak: [{ weekdays: [0, 1, 2, 3, 4, 5, 6], from: "17:00", to: "22:00" }],
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fac-live");
  // Price the venue: every space under it inherits.
  await facilities.updateFacility(
    { idempotencyKey: idem(), resourceId: w.resources.venue, version: 0, pricing: PRICING },
    { authData: w.owner },
  );
  // Enable public booking on the facility for family booking tests.
  await facilities.updateFacility(
    {
      idempotencyKey: idem(),
      resourceId: w.resources.pitch1,
      version: 0,
      publicBooking: {
        enabled: true,
        slotMinutes: 60,
        minMinutes: 60,
        maxMinutes: 180,
        horizonDays: 7,
        cancelHours: 24,
      },
    },
    { authData: w.owner },
  );
  // Enable public booking globally for family booking tests.
  await facilities.setFacilitySettings(
    { idempotencyKey: idem(), publicBookingEnabled: true },
    { authData: w.owner },
  );
});

const hire = (
  resourceId: string,
  days: number,
  from: string,
  to: string,
  over: Record<string, unknown> = {},
) => ({
  resourceId,
  kind: "hire",
  title: "Birthday kickabout",
  start: at(days, from).toISOString(),
  end: at(days, to).toISOString(),
  headcount: 12,
  customer: { kind: "external", name: "Gulf Corporate League", email: "bookings@gcl.example" },
  ...over,
});

describe("live publish: facility", () => {
  it("publishes facility update after updateFacility", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    // Get current version first
    const list = await facilities.facilities({}, { authData: w.owner });
    const pitch = list.facilities.find((f) => f.resource.id === w.resources.pitch1)!;
    await facilities.updateFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch1,
        version: pitch.profile.version,
        notes: "Updated notes",
      },
      { authData: w.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "facility",
        id: w.resources.pitch1,
        op: "update",
      }),
    );
    expect(call.scopePath).toContain(w.branch.path);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Olivia");
    spy.mockRestore();
  });

  it("publishes facility create for each new sub-pitch after subdivideFacility", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const res = await facilities.subdivideFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch2,
        plan: { kind: "pitch", names: ["Half A", "Half B"], capacityEach: 12 },
      },
      { authData: w.owner },
    );
    expect(res.facilities).toHaveLength(2);
    expect(spy).toHaveBeenCalledTimes(2);
    for (const v of res.facilities) {
      const call = spy.mock.calls.find((c) => c[0].id === v.resource.id)?.[0];
      expect(call).toEqual(
        expect.objectContaining({
          version: 1,
          tenantId: w.tenantId,
          resource: "facility",
          id: v.resource.id,
          op: "create",
        }),
      );
      expect(call?.scopePath).toContain(w.branch.path);
    }
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Olivia");
    spy.mockRestore();
  });
});

describe("live publish: facility_block", () => {
  it("publishes facility_block create after addFacilityBlock", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const block = await facilities.addFacilityBlock(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch1,
        kind: "blackout",
        reason: "Maintenance",
        start: at(3, "09:00").toISOString(),
        end: at(3, "12:00").toISOString(),
      },
      { authData: w.owner },
    );
    expect(block.block).toBeTruthy();
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "facility_block",
        id: block.block!.id,
        op: "create",
      }),
    );
    expect(call.scopePath).toContain(w.branch.path);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Olivia");
    spy.mockRestore();
  });

  it("publishes facility_block archive after removeFacilityBlock", async () => {
    const block = await facilities.addFacilityBlock(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch1,
        kind: "blackout",
        reason: "Temp",
        start: at(4, "09:00").toISOString(),
        end: at(4, "12:00").toISOString(),
      },
      { authData: w.owner },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await facilities.removeFacilityBlock(
      { idempotencyKey: idem(), blockId: block.block!.id },
      { authData: w.owner },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "facility_block",
        id: block.block!.id,
        op: "archive",
      }),
    );
    expect(call.scopePath).toContain(w.branch.path);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Olivia");
    spy.mockRestore();
  });
});

describe("live publish: facility_booking", () => {
  it("publishes facility_booking create after createFacilityBooking", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const d = hire(w.resources.pitch1, 5, "14:00", "16:00");
    const b = await facilities.createFacilityBooking(
      { ...d, idempotencyKey: idem(), acknowledgeWarnings: false },
      { authData: w.frontDesk },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "facility_booking",
        id: b.id,
        op: "create",
      }),
    );
    expect(call.scopePath).toContain(w.branch.path);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Dana");
    spy.mockRestore();
  });

  it("publishes facility_booking archive after cancelFacilityBooking", async () => {
    const d = hire(w.resources.pitch1, 6, "14:00", "16:00");
    const b = await facilities.createFacilityBooking(
      { ...d, idempotencyKey: idem(), acknowledgeWarnings: false },
      { authData: w.frontDesk },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await facilities.cancelFacilityBooking(
      { idempotencyKey: idem(), bookingId: b.id, reason: "Customer request" },
      { authData: w.frontDesk },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "facility_booking",
        id: b.id,
        op: "archive",
      }),
    );
    expect(call.scopePath).toContain(w.branch.path);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Dana");
    spy.mockRestore();
  });

  it("publishes facility_booking create after family bookFacility", async () => {
    const family = w.guardian;
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    const b = await facilities.bookFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch1,
        start: at(5, "10:00").toISOString(),
        end: at(5, "11:00").toISOString(),
        headcount: 8,
        title: "Family booking",
      },
      { authData: family },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "facility_booking",
        id: b.id,
        op: "create",
      }),
    );
    expect(call.scopePath).toContain(w.branch.path);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Sara");
    spy.mockRestore();
  });

  it("publishes facility_booking archive after family cancelMyFacilityBooking", async () => {
    const family = w.guardian;
    const b = await facilities.bookFacility(
      {
        idempotencyKey: idem(),
        resourceId: w.resources.pitch1,
        start: at(6, "14:00").toISOString(),
        end: at(6, "15:00").toISOString(),
        headcount: 8,
        title: "Family booking",
      },
      { authData: family },
    );
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    await facilities.cancelMyFacilityBooking(
      { idempotencyKey: idem(), bookingId: b.id },
      { authData: family },
    );
    expect(spy).toHaveBeenCalled();
    const call = spy.mock.calls[0]![0];
    expect(call).toEqual(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "facility_booking",
        id: b.id,
        op: "archive",
      }),
    );
    expect(call.scopePath).toContain(w.branch.path);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Sara");
    spy.mockRestore();
  });
});

describe("live publish: permission denied", () => {
  it("publishes nothing on permission denied", async () => {
    const spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
    try {
      await facilities.updateFacility(
        {
          idempotencyKey: idem(),
          resourceId: w.resources.pitch1,
          version: 0,
          notes: "Should fail",
        },
        { authData: w.coach },
      );
    } catch (e) {
      expect((e as { code?: string }).code).toBe("permission_denied");
    }
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
