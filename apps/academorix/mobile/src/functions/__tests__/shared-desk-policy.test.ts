import { describe, expect, it } from "vitest";

import {
  NOT_A_DESK,
  deskActionAllowed,
  deskDevices,
  sharedDeskPolicy,
  shiftEndBetween,
  withDeskDevice,
} from "../shared-desk-policy.function";

const ID = "4f1c2d3e-0000-4000-8000-000000000001";

const entries = (over: Record<string, unknown> = {}) =>
  Object.entries({
    devices: [{ id: ID, name: "Reception iPad", sharedDesk: true }],
    idleRelockMinutes: 2,
    unlock: "biometricOrPasscode",
    privacyCover: true,
    shiftEndSignOut: "",
    allowedActions: ["checkIn", "payments"],
    guidedAccess: false,
    ...over,
  }).map(([k, value]) => ({ key: `frontDesk.sharedDesk.${k}`, value }));

describe("sharedDeskPolicy", () => {
  it("is off for an unregistered or switched-off device", () => {
    expect(sharedDeskPolicy(entries(), "other-device-id")).toBe(NOT_A_DESK);
    expect(
      sharedDeskPolicy(entries({ devices: [{ id: ID, name: "x", sharedDesk: false }] }), ID),
    ).toBe(NOT_A_DESK);
    expect(sharedDeskPolicy(undefined, ID)).toBe(NOT_A_DESK);
    expect(sharedDeskPolicy(entries(), null)).toBe(NOT_A_DESK);
  });

  it("applies the academy's values on a registered desk", () => {
    const p = sharedDeskPolicy(
      entries({ idleRelockMinutes: 5, unlock: "biometricOnly", shiftEndSignOut: "21:30" }),
      ID,
    );
    expect(p).toMatchObject({
      active: true,
      relockMs: 300_000,
      allowPasscode: false,
      privacyCover: true,
      shiftEnd: "21:30",
      guidedAccess: false,
    });
  });

  it("defaults to a 2 minute relock and no shift sign-out", () => {
    const p = sharedDeskPolicy(entries({ idleRelockMinutes: undefined }), ID);
    expect(p.relockMs).toBe(120_000);
    expect(p.shiftEnd).toBeNull();
  });
});

describe("deskActionAllowed", () => {
  it("limits a desk to its allow-list and leaves other devices alone", () => {
    const desk = sharedDeskPolicy(entries(), ID);
    expect(deskActionAllowed(desk, "checkIn")).toBe(true);
    expect(deskActionAllowed(desk, "incidents")).toBe(false);
    expect(deskActionAllowed(NOT_A_DESK, "incidents")).toBe(true);
  });
});

describe("withDeskDevice / deskDevices", () => {
  it("adds a new device and toggles an existing one", () => {
    const added = withDeskDevice([], { id: ID, name: "Front iPad" }, true);
    expect(added).toEqual([{ id: ID, name: "Front iPad", sharedDesk: true }]);
    expect(withDeskDevice(added, { id: ID, name: "ignored" }, false)).toEqual([
      { id: ID, name: "Front iPad", sharedDesk: false },
    ]);
  });

  it("drops malformed entries", () => {
    expect(deskDevices([{ id: ID }, null, { id: ID, name: "a", sharedDesk: true }])).toHaveLength(
      1,
    );
    expect(deskDevices("nope")).toEqual([]);
  });
});

describe("shiftEndBetween", () => {
  const at = (h: number, m: number, day = 18) => new Date(2026, 9, day, h, m).getTime();

  it("fires once the local time passes the shift end", () => {
    expect(shiftEndBetween("22:00", at(21, 59), at(22, 0))).toBe(true);
    expect(shiftEndBetween("22:00", at(21, 0), at(21, 59))).toBe(false);
    expect(shiftEndBetween("22:00", at(22, 0), at(22, 5))).toBe(false);
  });

  it("catches a shift end missed while the app was closed overnight", () => {
    expect(shiftEndBetween("22:00", at(18, 0), at(8, 0, 19))).toBe(true);
  });
});
