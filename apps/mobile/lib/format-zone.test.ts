import { afterEach, describe, expect, it } from "vitest";

import { bindFormatTimeZone, localDayKey, time, zoneLabel } from "./format";

/* MOB-029: session times render in the academy's zone, not the device's. */
describe("academy time zone", () => {
  afterEach(() => bindFormatTimeZone(null));

  it("formats times and days in the bound zone", () => {
    bindFormatTimeZone("Asia/Dubai");
    expect(time("2026-10-25T02:00:00Z")).toBe("06:00");
    expect(localDayKey(new Date("2026-10-25T21:30:00Z"))).toBe("2026-10-26");
  });

  it("falls back to the device zone for an unknown or missing zone", () => {
    bindFormatTimeZone("Not/AZone");
    expect(zoneLabel()).toBeNull();
    bindFormatTimeZone(null);
    expect(zoneLabel()).toBeNull();
  });

  it("labels the zone only when it differs from the device's", () => {
    const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
    bindFormatTimeZone(device);
    expect(zoneLabel()).toBeNull();
    bindFormatTimeZone(device === "Pacific/Kiritimati" ? "Etc/GMT+12" : "Pacific/Kiritimati");
    expect(zoneLabel()).not.toBeNull();
  });
});
