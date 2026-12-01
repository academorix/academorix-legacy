/**
 * Purpose: unit tests of `createConsolePeripherals`: the academy's Ops switch off refuses the scanner and never touches
 *          a key or the election, even with the desk's setting on; the desk's setting off (the default, or saved
 *          settings that fail the schema) refuses too; both on hears scans; the desktop app builds no browser driver;
 *          a browser has no printer, drawer, terminal or display driver.
 * Boundary: test only; keys come from `fakeKeys`, the election is the memory method.
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3 (required test: the Ops-switch-off refusal; an Ops switch per academy per
 *                     device, off by default; nothing in the web console beyond the keystroke scanner).
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { DEVICE_KEYS } from "@academorix/peripherals";

import { fakeKeys, typeBurst } from "../../__tests__/fake-keys.fixture";
import { ElectionMethod, electLeader } from "../../coordinator";
import { MEMORY_ELECTIONS } from "../../coordinator/elect-in-memory.function";
import { createConsolePeripherals } from "../create-console-peripherals.function";

const SCANNER_ON = { barcodeScanner: { enabled: true, driver: "keystroke" } };
const refusedScan = { ok: false, error: { code: "unavailable", capability: "scanner" } };

/** The factory over a fresh key stream, counting how often the election is joined. */
function build(
  input: Pick<
    Parameters<typeof createConsolePeripherals>[0],
    "platform" | "academySwitches" | "savedDevices"
  >,
) {
  const keys = fakeKeys();
  let joined = 0;
  const peripherals = createConsolePeripherals({
    ...input,
    keys: keys.source,
    elect: () => {
      joined += 1;
      return electLeader("devices", { method: ElectionMethod.Memory });
    },
  });
  const heard: string[] = [];
  const stop = peripherals.barcodeScanner.onScan((code) => heard.push(code));
  typeBurst(keys.send, "PK-7F3Q-91", 1000);
  return { peripherals, keys, heard, stop, joined: () => joined };
}

describe("createConsolePeripherals", () => {
  afterEach(() => {
    MEMORY_ELECTIONS.clear();
  });

  it("refuses the scanner while the academy's Ops switch is off, even with the desk's setting on", async () => {
    for (const academySwitches of [{}, { barcodeScanner: false }]) {
      const desk = build({ platform: "web", academySwitches, savedDevices: SCANNER_ON });
      assert.equal(desk.peripherals.status.barcodeScanner, "academy_off");
      assert.deepEqual(await desk.peripherals.barcodeScanner.probe(), refusedScan);
      assert.deepEqual(desk.heard, [], "a scan never reached the screen");
      assert.equal(desk.keys.starts(), 0, "no key was listened to");
      assert.equal(desk.joined(), 0, "the device election was never joined");
    }
  });

  it("refuses the scanner while the desk's own setting is off, which is the default", async () => {
    for (const savedDevices of [
      {},
      undefined,
      "not settings",
      { barcodeScanner: { enabled: false, driver: "keystroke" } },
      {
        barcodeScanner: {
          enabled: true,
          driver: "keystroke",
          extra: "refused by the strict schema",
        },
      },
      { barcodeScanner: { enabled: true, driver: "keystroke" }, mystery: {} },
    ]) {
      const desk = build({
        platform: "web",
        academySwitches: { barcodeScanner: true },
        savedDevices,
      });
      assert.equal(desk.peripherals.status.barcodeScanner, "device_off");
      assert.deepEqual(await desk.peripherals.barcodeScanner.probe(), refusedScan);
      assert.deepEqual(desk.heard, []);
      assert.equal(desk.keys.starts(), 0);
    }
  });

  it("hears scans when the academy's switch and the desk's setting are both on", async () => {
    const desk = build({
      platform: "web",
      academySwitches: { barcodeScanner: true },
      savedDevices: SCANNER_ON,
    });
    assert.equal(desk.peripherals.status.barcodeScanner, "on");
    assert.deepEqual(await desk.peripherals.barcodeScanner.probe(), { ok: true, data: undefined });
    assert.deepEqual(desk.heard, ["PK-7F3Q-91"]);
    assert.equal(desk.joined(), 1);
    desk.stop();
    assert.equal(desk.keys.isListening(), false);
  });

  it("builds no browser driver inside the desktop app", async () => {
    const desk = build({
      platform: "desktop",
      academySwitches: { barcodeScanner: true },
      savedDevices: SCANNER_ON,
    });
    assert.equal(desk.peripherals.status.barcodeScanner, "wrong_platform");
    assert.deepEqual(desk.heard, []);
    assert.equal(desk.keys.starts(), 0);
  });

  it("gives a browser no printer, drawer, terminal or display, whatever is saved", async () => {
    const allOn = Object.fromEntries(DEVICE_KEYS.map((device) => [device, true]));
    const saved = Object.fromEntries(
      DEVICE_KEYS.map((device) => [device, { enabled: true, driver: "memory" }]),
    );
    const { peripherals } = build({ platform: "web", academySwitches: allOn, savedDevices: saved });
    for (const device of DEVICE_KEYS) assert.equal(peripherals.status[device], "wrong_platform");
    assert.deepEqual(await peripherals.receiptPrinter.print({ orderId: "p-1", lines: [] }), {
      ok: false,
      error: { code: "unavailable", capability: "print" },
    });
    assert.deepEqual(await peripherals.cashDrawer.open(), {
      ok: false,
      error: { code: "unavailable", capability: "print" },
    });
  });
});
