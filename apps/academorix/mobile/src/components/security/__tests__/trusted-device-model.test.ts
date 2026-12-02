import { describe, expect, it } from "vitest";

import {
  trustedDeviceKind,
  trustedDeviceMeta,
  trustedDevicesEmptyKey,
  trustedDevicesInOrder,
} from "../trusted-device-model";

/* ACA-2770: the pure parts of the phone's trusted-device list. */

describe("trusted devices on the phone", () => {
  it("shows a phone for the app and phone browsers, a computer otherwise", () => {
    expect(trustedDeviceKind({ client: "app", os: "iOS" })).toBe("mobile");
    expect(trustedDeviceKind({ client: "web", os: "Android" })).toBe("mobile");
    expect(trustedDeviceKind({ client: "web", os: "Windows" })).toBe("desktop");
    expect(trustedDeviceKind({ client: "web", os: null })).toBe("desktop");
  });

  it("says added, last used (or not yet) and until", () => {
    expect(
      trustedDeviceMeta({
        createdAt: "2026-11-01T10:00:00Z",
        lastUsedAt: null,
        expiresAt: "2026-12-01T10:00:00Z",
      }),
    ).toEqual({ added: "2026-11-01T10:00:00Z", lastUsed: null, until: "2026-12-01T10:00:00Z" });
  });

  it("puts this phone first and keeps the server's order for the rest", () => {
    const rows = [
      { id: "a", current: false },
      { id: "b", current: false },
      { id: "c", current: true },
    ];
    expect(trustedDevicesInOrder(rows).map((r) => r.id)).toEqual(["c", "a", "b"]);
  });

  it("with none listed, says how to add one, or that none can be trusted", () => {
    expect(trustedDevicesEmptyKey(14)).toBe("auth.security.trusted.empty");
    expect(trustedDevicesEmptyKey(0)).toBe("auth.security.trusted.none");
  });
});
