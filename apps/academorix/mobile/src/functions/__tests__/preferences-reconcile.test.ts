import { describe, expect, it } from "vitest";

import { reconcile } from "../preferences-reconcile.function";

describe("reconcile (S.46, S.47)", () => {
  it("first look: a server value wins on a new device", () => {
    expect(reconcile(null, "ar", "en")).toEqual({ apply: "ar" });
    expect(reconcile(null, "ar", "ar")).toEqual({});
  });

  it("first look: nothing on the server saves what the device chose before sign-in", () => {
    expect(reconcile(null, null, "ru")).toEqual({ push: "ru" });
    expect(reconcile(null, null, null)).toEqual({});
  });

  it("a change on the device is saved once, and not reverted while the write is in flight", () => {
    const seen = { server: "en", device: "en" };
    expect(reconcile(seen, "en", "ar")).toEqual({ push: "ar" });
    // next render: server still answers the old value
    expect(reconcile({ server: "en", device: "ar" }, "en", "ar")).toEqual({});
    // the refetch lands
    expect(reconcile({ server: "en", device: "ar" }, "ar", "ar")).toEqual({});
  });

  it("a change on the server (Settings, another device) reaches the device", () => {
    expect(reconcile({ server: "granted", device: "granted" }, "denied", "granted")).toEqual({
      apply: "denied",
    });
  });

  it("a device with nothing chosen never clears the server", () => {
    expect(reconcile({ server: "granted", device: "granted" }, "granted", null)).toEqual({});
  });
  it("a device change still unsaved when the bundle reloaded is saved, not reverted (4.12)", () => {
    // Arabic chosen, the RTL reload happened before the save landed: server still "en"
    expect(reconcile(null, "en", "ar", "ar")).toEqual({ push: "ar" });
    // nothing on the server yet
    expect(reconcile(null, null, "ar", "ar")).toEqual({ push: "ar" });
    // the save had landed: nothing to do
    expect(reconcile(null, "ar", "ar", "ar")).toEqual({});
    // a stale pending value the device no longer holds does not override the server
    expect(reconcile(null, "en", "ru", "ar")).toEqual({ apply: "en" });
  });
});
