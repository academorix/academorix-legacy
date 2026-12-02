import assert from "node:assert/strict";
import { test } from "node:test";

import type { BoundDevice, BoundDevices, RebindRequest } from "@academorix/oversight-api";

import {
  canRequestRebind,
  deviceNameProblem,
  deviceStorageKey,
  forgetDevice,
  ownDevices,
  rebindsToDecide,
  rememberDevice,
  rememberedDevice,
  thisDeviceOf,
} from "../bound-devices.function.ts";

const official = (id: string) => ({ id, name: { en: id }, initials: "XX" }) as never;
const device = (id: string, over: Partial<BoundDevice> = {}): BoundDevice => ({
  id,
  name: id,
  kind: "web",
  platform: "web",
  state: "active",
  boundAt: "2026-10-02T09:05:00+04:00",
  attestation: "not_applicable",
  owner: official("ofc_a"),
  ...over,
});
const rebind = (id: string, over: Partial<RebindRequest> = {}): RebindRequest => ({
  id,
  device: device("d1"),
  official: official("ofc_a"),
  reason: "new_phone",
  state: "waiting",
  requestedAt: "2026-11-17T09:00:00Z",
  ...over,
});

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

test("this browser's device id is kept per official, and only an id", () => {
  const store = memory();
  assert.equal(rememberedDevice("ofc_a", store), null);
  rememberDevice("ofc_a", "dev_1", store);
  assert.equal(rememberedDevice("ofc_a", store), "dev_1");
  assert.equal(rememberedDevice("ofc_b", store), null);
  assert.deepEqual([...store.data.values()], ["dev_1"]);
  assert.equal(store.data.has(deviceStorageKey("ofc_a")), true);
  forgetDevice("ofc_a", store);
  assert.equal(rememberedDevice("ofc_a", store), null);
});

test("blocked storage is 'none', never an error", () => {
  const broken = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(rememberedDevice("ofc_a", broken), null);
  assert.doesNotThrow(() => rememberDevice("ofc_a", "d", broken));
  assert.doesNotThrow(() => forgetDevice("ofc_a", broken));
  assert.equal(rememberedDevice("ofc_a", null), null);
});

test("which device is this browser: the remembered one while it works; none remembered adopts the sample's browser only when asked", () => {
  const list = [
    device("phone", { kind: "native", platform: "ios" }),
    device("browser"),
    device("old", { state: "ended" }),
  ];
  assert.equal(thisDeviceOf(list, "browser", false)?.id, "browser");
  // A remembered device that no longer works is not this browser: the person binds again.
  assert.equal(thisDeviceOf(list, "old", true), null);
  assert.equal(thisDeviceOf(list, "gone", true), null);
  // None remembered: a real browser has none; the sample adopts its web device.
  assert.equal(thisDeviceOf(list, null, false), null);
  assert.equal(thisDeviceOf(list, null, true)?.id, "browser");
  // A phone is never taken for a browser.
  assert.equal(
    thisDeviceOf([device("phone", { kind: "native", platform: "ios" })], null, true),
    null,
  );
  // Waiting for a rebind is not usable.
  assert.equal(thisDeviceOf([device("b", { state: "rebind_pending" })], "b", true), null);
});

test("an authority-wide list holds others' devices; the caller's own are picked out by owner", () => {
  const list: BoundDevices = {
    devices: [device("a1"), device("b1", { owner: official("ofc_b") })],
    rebinds: [],
    canApprove: true,
  };
  assert.deepEqual(
    ownDevices(list, "ofc_a").map((d) => d.id),
    ["a1"],
  );
});

test("a device can ask to be bound again only while it works and no request waits", () => {
  assert.equal(canRequestRebind(device("d1"), []), true);
  assert.equal(canRequestRebind(device("d1", { state: "ended" }), []), false);
  assert.equal(canRequestRebind(device("d1", { state: "rebind_pending" }), []), false);
  assert.equal(canRequestRebind(device("d1"), [rebind("r1")]), false);
  assert.equal(canRequestRebind(device("d1"), [rebind("r1", { state: "approved" })]), true);
});

test("the rebinds an official decides are the waiting ones of other people, and only for a manager", () => {
  const rebinds = [
    rebind("r1"),
    rebind("r2", { official: official("ofc_me") }),
    rebind("r3", { state: "declined" }),
  ];
  assert.deepEqual(
    rebindsToDecide({ rebinds, canApprove: true }, "ofc_me").map((r) => r.id),
    ["r1"],
  );
  assert.deepEqual(rebindsToDecide({ rebinds, canApprove: false }, "ofc_me"), []);
});

test("a device's name is one to sixty characters", () => {
  assert.equal(deviceNameProblem(""), "empty");
  assert.equal(deviceNameProblem("   "), "empty");
  assert.equal(deviceNameProblem("x".repeat(61)), "long");
  assert.equal(deviceNameProblem("This browser"), null);
});
