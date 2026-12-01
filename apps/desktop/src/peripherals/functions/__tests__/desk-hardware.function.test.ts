// Academorix file contract:
// Purpose: desk hardware's rules end to end over fakes: with the academy's Ops switch off every device refuses and no
//          printer is reached, whatever the desk says; with the desk's own setting off likewise; with both on the job
//          prints; the drawer opens only through its printer and its own switches; the scanner listens only while on,
//          and a scan is dropped once the academy switches it off; a desk with no device never asks the server.
// Boundary: fake switches, settings file, printer and key stream; no Electron.
// Runtime: node --test.
// Governing contract: ACA-2792 (Ops switch per academy per device, off by default; the drivers refuse while it is off).

import assert from "node:assert/strict";
import { test } from "node:test";

import type { AcademySwitches } from "@academorix/peripherals";

import type { DataFilePort } from "../../../functions/shell-state.function.ts";
import { fakePrinter, type FakePrinter } from "../../__tests__/fake-printer-io.fixture.ts";
import type { KeyInput } from "../../types/key-input.type.ts";
import { createDeskHardware } from "../desk-hardware.function.ts";
import { desktopPeripheralsProvider } from "../desktop-peripherals-provider.function.ts";
import { deviceConfigStore } from "../device-config-store.function.ts";
import { createKeyRelay } from "../key-relay.function.ts";
import { parseDeskDevices } from "../parse-desk-devices.function.ts";

const ON: AcademySwitches = {
  receiptPrinter: true,
  cashDrawer: true,
  labelPrinter: true,
  barcodeScanner: true,
};
const OFF: AcademySwitches = {};
const DESK = {
  receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://10.0.0.21:9100" },
  cashDrawer: { enabled: true, driver: "printer_kick", pin: 5 },
  labelPrinter: { enabled: true, driver: "zpl", address: "tcp://10.0.0.22:9100" },
  barcodeScanner: { enabled: true, driver: "hid" },
};
const refusedPrint = { ok: false, error: { code: "unavailable", capability: "print" } };

function world(switches: AcademySwitches, desk: unknown = DESK) {
  const files = new Map<string, string>([["peripherals.json", JSON.stringify(desk)]]);
  const port: DataFilePort = {
    read: async (name) => files.get(name) ?? null,
    write: async (name, text) => {
      files.set(name, text);
    },
    remove: async (name) => {
      files.delete(name);
    },
  };
  const state = { switches, reads: 0 };
  const printer: FakePrinter = fakePrinter();
  const relay = createKeyRelay();
  const clock = { now: 0 };
  const scans: string[] = [];
  const hw = createDeskHardware({
    switches: {
      read: async () => {
        state.reads++;
        return state.switches;
      },
      forget: () => undefined,
    },
    devices: deviceConfigStore(port, () => undefined),
    provider: desktopPeripheralsProvider({
      io: printer.io,
      keys: relay.source,
      now: () => clock.now,
    }),
    sendScan: (code) => scans.push(code),
  });
  const typeScan = (code: string) => {
    for (const key of [...code, "Enter"]) {
      clock.now += 10;
      const input: KeyInput = {
        type: "keyDown",
        key,
        isAutoRepeat: false,
        control: false,
        meta: false,
        alt: false,
        source: 1,
      };
      relay.push(input);
    }
  };
  return { hw, state, printer, scans, typeScan, files };
}

const flush = () => new Promise<void>((done) => setTimeout(done, 0));

test("Ops switch off: every device refuses and no printer is reached, whatever the desk says", async () => {
  const w = world(OFF);
  const desk = await w.hw.peripherals();
  assert.deepEqual(
    await desk.receiptPrinter.print({ orderId: "pay_1", lines: ["x"] }),
    refusedPrint,
  );
  assert.deepEqual(await desk.cashDrawer.open(), refusedPrint);
  assert.deepEqual(
    await desk.labelPrinter.print({ jobId: "j", copies: 1, format: "zpl", zpl: "^XA^XZ" }),
    refusedPrint,
  );
  assert.deepEqual(await desk.barcodeScanner.probe(), {
    ok: false,
    error: { code: "unavailable", capability: "scanner" },
  });
  assert.deepEqual(w.printer.connects, []);
  assert.deepEqual((await w.hw.state()).status, {
    receiptPrinter: "academy_off",
    labelPrinter: "academy_off",
    cashDrawer: "academy_off",
    barcodeScanner: "academy_off",
    cardTerminal: "academy_off",
    customerDisplay: "academy_off",
  });
});

test("Ops switch on for one device only: that device works, the others still refuse", async () => {
  const w = world({ receiptPrinter: true });
  const desk = await w.hw.peripherals();
  const printed = await desk.receiptPrinter.print({ orderId: "pay_2", lines: ["Paid"] });
  assert.deepEqual(printed, {
    ok: true,
    data: { printer: "tcp://10.0.0.21:9100", orderId: "pay_2" },
  });
  assert.deepEqual(await desk.cashDrawer.open(), refusedPrint);
  // The printer the factory hands out never pulses the drawer, so the drawer can't open through it.
  assert.deepEqual(await desk.receiptPrinter.kickDrawer(5), refusedPrint);
  assert.equal(w.printer.sent.length, 1);
});

test("the desk's own setting off refuses even with the Ops switch on", async () => {
  const w = world(ON, {});
  const desk = await w.hw.peripherals();
  assert.deepEqual(
    await desk.receiptPrinter.print({ orderId: "pay_3", lines: ["x"] }),
    refusedPrint,
  );
  assert.equal((await w.hw.state()).status.receiptPrinter, "device_off");
  assert.deepEqual(w.printer.connects, []);
});

test("both on: the receipt prints, the drawer opens with an ESC/POS kick on its pin, the label prints", async () => {
  const w = world(ON);
  const desk = await w.hw.peripherals();
  assert.equal((await desk.receiptPrinter.print({ orderId: "pay_4", lines: ["x"] })).ok, true);
  assert.deepEqual(await desk.cashDrawer.open(), { ok: true, data: undefined });
  assert.equal(
    (await desk.labelPrinter.print({ jobId: "j", copies: 1, format: "zpl", zpl: "^XA^XZ" })).ok,
    true,
  );
  assert.ok(w.printer.sent.some((s) => s.bytes.join() === [27, 112, 1, 25, 250].join()));
  assert.ok(w.printer.connects.some((c) => c.host === "10.0.0.22"));
});

test("the drawer waits for the receipt printer it is wired to", async () => {
  const w = world({ cashDrawer: true });
  assert.equal((await w.hw.state()).status.cashDrawer, "needs_receipt_printer");
  assert.deepEqual(await (await w.hw.peripherals()).cashDrawer.open(), refusedPrint);
});

test("the scanner listens only while on; a scan is sent as the code, and dropped once Ops turns it off", async () => {
  const w = world(OFF);
  await w.hw.refreshScanner();
  w.typeScan("PK-7F3Q-91");
  await flush();
  assert.deepEqual(w.scans, [], "off: nothing is heard");
  w.state.switches = ON;
  await w.hw.refreshScanner();
  w.typeScan("PK-7F3Q-91");
  await flush();
  assert.deepEqual(w.scans, ["PK-7F3Q-91"]);
  // Ops turns it off between two scans: the next scan is re-checked and dropped, and the scanner stops.
  w.state.switches = { ...ON, barcodeScanner: false };
  w.typeScan("CHK-2");
  await flush();
  w.state.switches = ON;
  w.typeScan("CHK-3");
  await flush();
  assert.deepEqual(w.scans, ["PK-7F3Q-91"]);
  w.hw.stopScanner();
});

test("two refreshes never both subscribe: one scan is sent once", async () => {
  const w = world(ON);
  await Promise.all([w.hw.refreshScanner(), w.hw.refreshScanner(), w.hw.refreshScanner()]);
  w.typeScan("ONCE01");
  await flush();
  assert.deepEqual(w.scans, ["ONCE01"]);
  w.hw.stopScanner();
});

test("configure saves checked settings and the scanner follows them", async () => {
  const w = world(ON, {});
  await w.hw.refreshScanner();
  w.typeScan("NOPE01");
  await flush();
  assert.deepEqual(w.scans, []);
  const devices = parseDeskDevices({ barcodeScanner: { enabled: true, driver: "hid" } });
  assert.ok(devices);
  const state = await w.hw.configure(devices);
  assert.equal(state.status.barcodeScanner, "on");
  assert.equal(state.devices.barcodeScanner.enabled, true);
  assert.match(w.files.get("peripherals.json") ?? "", /"barcodeScanner"/);
  w.typeScan("YES001");
  await flush();
  assert.deepEqual(w.scans, ["YES001"]);
  w.hw.stopScanner();
});

test("a desk with no device on never asks the server", async () => {
  const w = world(ON, {});
  await w.hw.peripherals();
  await w.hw.state();
  await w.hw.refreshScanner();
  assert.equal(w.state.reads, 0);
  const on = world(ON);
  await on.hw.state();
  assert.equal(on.state.reads, 1);
});

test("a settings file that does not check out is every device off", async () => {
  for (const text of [
    "not json",
    JSON.stringify({
      receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://10.0.0.21:22" },
    }),
  ]) {
    const w = world(ON);
    w.files.set("peripherals.json", text);
    assert.equal((await w.hw.state()).status.receiptPrinter, "device_off");
  }
});
