import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import type * as DeskHome from "../../styles/peripherals";
import {
  fakeKeys,
  typeBurst,
  type FakeKeys,
} from "../../styles/peripherals/__tests__/fake-keys.fixture";
import { ElectionMethod, electLeader } from "../../styles/peripherals/coordinator";
import { MEMORY_ELECTIONS } from "../../styles/peripherals/coordinator/elect-in-memory.function";
import { createConsolePeripherals } from "../../styles/peripherals/functions/create-console-peripherals.function";
import { readDeskDevices } from "../../styles/peripherals/functions/read-desk-devices.function";
import { startDeskScanner, type DeskScannerStatus } from "../desk-scanner";

/*
 * The desk scanner a screen starts (ACA-2792 wave h3): it never loads the desk hardware home while the academy's Ops
 * switch is off, reports the port's status once the home arrives, hands each scan to the screen until stopped, and
 * reports a failed chunk. The home is the real factory over a fake key stream and the memory election.
 */

const SCANNER_ON = JSON.stringify({ barcodeScanner: { enabled: true, driver: "keystroke" } });

/** Lets the pending promise callbacks run. */
const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/** A desk hardware home over `keys`, recording what it was asked. */
function fakeHome(keys: FakeKeys) {
  const asked: Parameters<typeof DeskHome.createDeskPeripherals>[0][] = [];
  let loads = 0;
  const home: Pick<typeof DeskHome, "createDeskPeripherals"> = {
    createDeskPeripherals: (input) => {
      asked.push(input);
      return createConsolePeripherals({
        platform: input.platform,
        academySwitches: input.academySwitches,
        savedDevices: readDeskDevices(input.storage),
        keys: keys.source,
        elect: () => electLeader("devices", { method: ElectionMethod.Memory }),
      });
    },
  };
  return {
    asked,
    loads: () => loads,
    load: async () => {
      loads += 1;
      return home;
    },
  };
}

const storage = (saved: string | null) => ({ getItem: () => saved });

describe("startDeskScanner", () => {
  afterEach(() => {
    MEMORY_ELECTIONS.clear();
  });

  it("never loads the desk hardware while the academy's Ops switch is off", async () => {
    const keys = fakeKeys();
    const home = fakeHome(keys);
    const statuses: DeskScannerStatus[] = [];
    startDeskScanner({
      academyOn: false,
      platform: "web",
      storage: storage(SCANNER_ON),
      onScan: () => assert.fail("a scan reached the screen"),
      onStatus: (status) => statuses.push(status),
      load: home.load,
    });
    assert.deepEqual(statuses, [], "the status is never reported synchronously");
    await settle();
    assert.deepEqual(statuses, ["academy_off"]);
    assert.equal(home.loads(), 0);
    typeBurst(keys.send, "PK-7F3Q-91", 1000);
    assert.equal(keys.starts(), 0);
  });

  it("loads the home once the switch is on, reports the port's status and hands each scan on until stopped", async () => {
    const keys = fakeKeys();
    const home = fakeHome(keys);
    const statuses: DeskScannerStatus[] = [];
    const heard: string[] = [];
    const stop = startDeskScanner({
      academyOn: true,
      platform: "web",
      storage: storage(SCANNER_ON),
      onScan: (code) => heard.push(code),
      onStatus: (status) => statuses.push(status),
      load: home.load,
    });
    await settle();
    assert.deepEqual(statuses, ["on"]);
    assert.deepEqual(
      home.asked.map((input) => [input.platform, input.academySwitches]),
      [["web", { barcodeScanner: true }]],
    );
    const enterAt = typeBurst(keys.send, "PK-7F3Q-91", 1000);
    stop();
    typeBurst(keys.send, "4006381333931", enterAt + 1000);
    assert.deepEqual(heard, ["PK-7F3Q-91"]);
    assert.equal(keys.isListening(), false);
  });

  it("reports the desk's own setting being off, and hears nothing", async () => {
    const keys = fakeKeys();
    const home = fakeHome(keys);
    const statuses: DeskScannerStatus[] = [];
    startDeskScanner({
      academyOn: true,
      platform: "web",
      storage: storage(null),
      onScan: () => assert.fail("a scan reached the screen"),
      onStatus: (status) => statuses.push(status),
      load: home.load,
    });
    await settle();
    typeBurst(keys.send, "PK-7F3Q-91", 1000);
    assert.deepEqual(statuses, ["device_off"]);
    assert.equal(keys.starts(), 0);
  });

  it("subscribes nothing when stopped before the home arrives", async () => {
    const keys = fakeKeys();
    const home = fakeHome(keys);
    const statuses: DeskScannerStatus[] = [];
    const stop = startDeskScanner({
      academyOn: true,
      platform: "web",
      storage: storage(SCANNER_ON),
      onScan: () => assert.fail("a scan reached the screen"),
      onStatus: (status) => statuses.push(status),
      load: home.load,
    });
    stop();
    await settle();
    assert.deepEqual(statuses, []);
    assert.equal(home.asked.length, 0);
    assert.equal(keys.starts(), 0);
  });

  it("reports a home that failed to load", async () => {
    const statuses: DeskScannerStatus[] = [];
    startDeskScanner({
      academyOn: true,
      platform: "web",
      storage: undefined,
      onScan: () => assert.fail("a scan reached the screen"),
      onStatus: (status) => statuses.push(status),
      load: () => Promise.reject(new Error("Failed to fetch dynamically imported module")),
    });
    await settle();
    assert.deepEqual(statuses, ["load_failed"]);
  });
});
