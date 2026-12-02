import assert from "node:assert/strict";
import test from "node:test";

import {
  trustedDeviceKind,
  trustedDevicesEmptyKey,
  trustedDevicesInOrder,
  trustedDeviceWords,
} from "../trusted-devices-model";

/* ACA-2770: the pure parts of the trusted-device list. */

test("the app and phone browsers show a phone; anything else a computer", () => {
  assert.equal(trustedDeviceKind({ client: "app", os: "iOS" }), "mobile");
  assert.equal(trustedDeviceKind({ client: "web", os: "Android" }), "mobile");
  assert.equal(trustedDeviceKind({ client: "web", os: "iOS" }), "mobile");
  assert.equal(trustedDeviceKind({ client: "web", os: "macOS" }), "desktop");
  assert.equal(trustedDeviceKind({ client: "web", os: null }), "desktop");
});

test("a row reads 'browser on system', or the browser alone", () => {
  assert.deepEqual(trustedDeviceWords({ browser: "Chrome", os: "macOS" }), {
    key: "auth.security.deviceName",
    browser: "Chrome",
    os: "macOS",
  });
  assert.deepEqual(trustedDeviceWords({ browser: "Safari", os: null }), { browser: "Safari" });
});

test("this device comes first; the others keep the server's order", () => {
  const rows = [
    { id: "a", current: false },
    { id: "b", current: true },
    { id: "c", current: false },
  ];
  assert.deepEqual(
    trustedDevicesInOrder(rows).map((r) => r.id),
    ["b", "a", "c"],
  );
});

test("with no device, the line says how to add one, or that none can be trusted", () => {
  assert.equal(trustedDevicesEmptyKey(30), "auth.security.trusted.empty");
  assert.equal(trustedDevicesEmptyKey(0), "auth.security.trusted.none");
});
