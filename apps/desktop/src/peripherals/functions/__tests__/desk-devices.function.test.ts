// Academorix file contract:
// Purpose: the desk's device settings: a new desk is all off; an enabled ESC/POS or ZPL printer needs an address main
//          may use (a raw printing port 9100 to 9103, a printer device, a printer share) and nothing else; the store
//          reads what it saved and treats a missing, unreadable or malformed file as all off.
// Boundary: a fake file port; no Electron, no disk.
// Runtime: node --test.
// Governing contract: ACA-2792 (every device off by default; renderer content never reaches more than the printer).

import assert from "node:assert/strict";
import { test } from "node:test";

import type { DataFilePort } from "../../../functions/shell-state.function.ts";
import { deviceConfigStore } from "../device-config-store.function.ts";
import { isDesktopPrinterAddress } from "../is-desktop-printer-address.function.ts";
import { deskDevicesOff, parseDeskDevices } from "../parse-desk-devices.function.ts";

test("a printer address main may use is a raw printing port, a printer device or a share; never empty", () => {
  for (const ok of [
    "tcp://10.0.0.21:9100",
    "tcp://10.0.0.21:9101",
    "tcp://printer.local:9103",
    "tcp://[fd00::21]:9100",
    "/dev/usb/lp0",
    "\\\\desk-pc\\Receipt",
  ])
    assert.equal(isDesktopPrinterAddress(ok), true, ok);
  for (const no of [
    "",
    "tcp://10.0.0.21:22",
    "tcp://10.0.0.21:80",
    "tcp://10.0.0.21:9104",
    "tcp://bad host:9100",
  ])
    assert.equal(isDesktopPrinterAddress(no), false, no);
});

test("a new desk is all off, and turning a device on takes its full settings", () => {
  const off = deskDevicesOff();
  for (const device of Object.values(off)) assert.equal(device.enabled, false);
  assert.deepEqual(parseDeskDevices({}), off);
  const desk = parseDeskDevices({
    receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://10.0.0.21:9100" },
    cashDrawer: { enabled: true, driver: "printer_kick", pin: 5 },
    barcodeScanner: { enabled: true, driver: "hid", keyGapMs: 40 },
  });
  assert.ok(desk);
  assert.equal(desk.receiptPrinter.enabled, true);
  assert.equal(desk.cashDrawer.pin, 5);
  assert.equal(desk.barcodeScanner.keyGapMs, 40);
});

test("settings the desktop can't use are refused whole", () => {
  for (const bad of [
    { receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://10.0.0.21:6379" } },
    { labelPrinter: { enabled: true, driver: "zpl", address: "tcp://10.0.0.21:443" } },
    { receiptPrinter: { enabled: true, driver: "escpos", address: "" } },
    { receiptPrinter: { enabled: true, driver: "escpos", address: "/dev/sda" } },
    { receiptPrinter: { enabled: true, driver: "escpos", address: "/etc/passwd" } },
    { receiptPrinter: { enabled: true, driver: "escpos", address: "\\\\.\\PhysicalDrive0" } },
    { cashDrawer: { enabled: true, driver: "printer_kick", pin: 3 } },
    { barcodeScanner: { enabled: true, driver: "hid", keyGapMs: 5000 } },
    { somethingElse: true },
    null,
    "x",
  ])
    assert.equal(parseDeskDevices(bad), null, JSON.stringify(bad));
  // A printer that is off may keep an address it can't use yet: it is never reached.
  assert.ok(
    parseDeskDevices({
      receiptPrinter: { enabled: false, driver: "escpos", address: "tcp://10.0.0.21:22" },
    }),
  );
});

function files(initial: Record<string, string> = {}, broken = false) {
  const map = new Map(Object.entries(initial));
  const port: DataFilePort = {
    read: async (name) => {
      if (broken) throw new Error("unreadable");
      return map.get(name) ?? null;
    },
    write: async (name, text) => {
      map.set(name, text);
    },
    remove: async (name) => {
      map.delete(name);
    },
  };
  return { map, port };
}

test("the store reads what it saved; a missing, unreadable or malformed file is all off", async () => {
  const warnings: string[] = [];
  const f = files();
  const store = deviceConfigStore(f.port, (m) => warnings.push(m));
  assert.deepEqual(await store.get(), deskDevicesOff());
  const desk = parseDeskDevices({ barcodeScanner: { enabled: true, driver: "hid" } });
  assert.ok(desk);
  await store.set(desk);
  assert.deepEqual(await store.get(), desk);
  for (const text of [
    "not json",
    "[]",
    JSON.stringify({ receiptPrinter: { enabled: true, driver: "escpos", address: "tcp://x:1" } }),
  ]) {
    const g = files({ "peripherals.json": text });
    assert.deepEqual(
      await deviceConfigStore(g.port, (m) => warnings.push(m)).get(),
      deskDevicesOff(),
    );
  }
  assert.equal(warnings.length, 3);
  assert.ok(
    warnings.every((w) => !w.includes("tcp://")),
    "a warning never names an address",
  );
  const unreadable = files({}, true);
  assert.deepEqual(
    await deviceConfigStore(unreadable.port, () => undefined).get(),
    deskDevicesOff(),
  );
});
