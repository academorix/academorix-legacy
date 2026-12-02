/**
 * Purpose: unit tests of the home's browser plumbing: `windowKeySource` (keydown in the capture phase as keystrokes,
 *          modifiers as `modified`, blur as `leave`, nothing after stop), `electDeviceOwner` (the device election,
 *          resigned on `pagehide` so the lock passes on, kept for a back-forward cache page) and `readDeskDevices`
 *          (missing, throwing or broken storage reads as `{}`).
 * Boundary: test only; the window is an `EventTarget`, the locks are `fakeTabLocks`.
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3 (keystroke scanner; the lock passes on when the leader closes; each device off
 *                     by default).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fakeTabLocks, settle } from "../../__tests__/fake-tab-locks.fixture";
import { DESK_DEVICES_KEY } from "../../constants/peripherals.constant";
import { ElectionMethod } from "../../coordinator";
import type { WebKeyEvent } from "../../types/web-key-source.type";
import { electDeviceOwner } from "../elect-device-owner.function";
import { readDeskDevices } from "../read-desk-devices.function";
import { windowKeySource } from "../window-key-source.function";

/** A keydown event as a browser builds it (Node has no KeyboardEvent). */
function keydown(key: string, flags: Record<string, boolean> = {}): Event {
  return Object.assign(new Event("keydown"), {
    key,
    repeat: false,
    isComposing: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...flags,
  });
}

describe("windowKeySource", () => {
  it("delivers each keydown with its time stamp, and blur as leave, until stopped", () => {
    const page = new EventTarget();
    const seen: WebKeyEvent[] = [];
    const stop = windowKeySource(page).start((event) => seen.push(event));
    const a = keydown("A");
    page.dispatchEvent(a);
    page.dispatchEvent(keydown("x", { ctrlKey: true }));
    page.dispatchEvent(keydown("y", { metaKey: true }));
    page.dispatchEvent(keydown("z", { altKey: true }));
    page.dispatchEvent(keydown("4", { repeat: true, isComposing: true }));
    page.dispatchEvent(new Event("keydown")); // no key: not a keyboard event
    page.dispatchEvent(new Event("blur"));
    stop();
    page.dispatchEvent(keydown("B"));
    page.dispatchEvent(new Event("blur"));
    const plain = { repeat: false, composing: false, modified: false };
    const untimed = seen.map((event) => (event.type === "key" ? { ...event, at: 0 } : event));
    assert.deepEqual(untimed, [
      { type: "key", key: "A", at: 0, ...plain },
      { type: "key", key: "x", at: 0, ...plain, modified: true },
      { type: "key", key: "y", at: 0, ...plain, modified: true },
      { type: "key", key: "z", at: 0, ...plain, modified: true },
      { type: "key", key: "4", at: 0, repeat: true, composing: true, modified: false },
      { type: "leave" },
    ]);
    assert.equal(seen[0]?.type === "key" ? seen[0].at : null, a.timeStamp);
  });

  it("never prevents a key: the page still gets it", () => {
    const page = new EventTarget();
    windowKeySource(page).start(() => undefined);
    const event = keydown("Enter");
    page.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
  });
});

describe("electDeviceOwner", () => {
  it("joins the device election under its prefixed lock name", () => {
    const { locks, requested } = fakeTabLocks();
    const election = electDeviceOwner(new EventTarget(), {
      method: ElectionMethod.WebLocks,
      locks,
    });
    assert.equal(election.name, "peripherals.devices");
    assert.deepEqual(requested, ["academorix.coordinator:peripherals.devices"]);
    assert.equal(election.isLeader.get(), true);
  });

  it("passes the lock on when the leader's page closes", async () => {
    const { locks } = fakeTabLocks();
    const options = { method: ElectionMethod.WebLocks, locks };
    const firstPage = new EventTarget();
    const first = electDeviceOwner(firstPage, options);
    const second = electDeviceOwner(new EventTarget(), options);
    assert.deepEqual([first.isLeader.get(), second.isLeader.get()], [true, false]);
    firstPage.dispatchEvent(new Event("pagehide"));
    await settle();
    assert.deepEqual([first.isLeader.get(), second.isLeader.get()], [false, true]);
  });

  it("keeps its place when the page goes into the back-forward cache", async () => {
    const { locks } = fakeTabLocks();
    const options = { method: ElectionMethod.WebLocks, locks };
    const page = new EventTarget();
    const first = electDeviceOwner(page, options);
    const second = electDeviceOwner(new EventTarget(), options);
    page.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
    await settle();
    assert.deepEqual([first.isLeader.get(), second.isLeader.get()], [true, false]);
  });

  it("stops listening for pagehide once it resigned", async () => {
    const { locks } = fakeTabLocks();
    const options = { method: ElectionMethod.WebLocks, locks };
    const page = new EventTarget();
    const first = electDeviceOwner(page, options);
    first.resign();
    await settle();
    const second = electDeviceOwner(new EventTarget(), options);
    page.dispatchEvent(new Event("pagehide"));
    await settle();
    assert.equal(second.isLeader.get(), true);
    assert.equal(first.isLeader.get(), false);
  });
});

describe("readDeskDevices", () => {
  it("reads the saved settings and treats anything unreadable as nothing saved", () => {
    const saved = { barcodeScanner: { enabled: true, driver: "keystroke" } };
    const storage = (value: string | null) => ({
      getItem: (key: string) => (key === DESK_DEVICES_KEY ? value : "wrong key"),
    });
    assert.deepEqual(readDeskDevices(storage(JSON.stringify(saved))), saved);
    assert.deepEqual(readDeskDevices(storage(null)), {});
    assert.deepEqual(readDeskDevices(storage("{not json")), {});
    assert.deepEqual(readDeskDevices(undefined), {});
    assert.deepEqual(
      readDeskDevices({
        getItem: () => {
          throw new Error("SecurityError: blocked site data");
        },
      }),
      {},
    );
  });
});
