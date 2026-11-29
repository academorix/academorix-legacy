// Academorix file contract:
// Purpose: the desk's device settings: a new desk is all off; an enabled ESC/POS or ZPL printer needs an address main
//          may use (a private address on a raw printing port 9100 to 9103, a printer device off Windows, a share on
//          localhost or a private address on Windows) and nothing else, so no address points main at the internet;
//          the store reads what it saved and treats a missing, unreadable or malformed file as all off.
// Boundary: a fake file port; no Electron, no disk.
// Runtime: node --test.
// Governing contract: ACA-2792 (every device off by default; renderer content never reaches more than the printer).

import assert from "node:assert/strict";
import { test } from "node:test";

import type { DataFilePort } from "../../../functions/shell-state.function.ts";
import { deviceConfigStore } from "../device-config-store.function.ts";
import {
  isDesktopPrinterAddress,
  type PrinterPlatform,
} from "../is-desktop-printer-address.function.ts";
import { deskDevicesOff, parseDeskDevices } from "../parse-desk-devices.function.ts";

/** The platforms main runs on. */
const PLATFORMS: readonly PrinterPlatform[] = ["darwin", "linux", "win32"];

/** The addresses the h2 verify probe got accepted: every one points main at a host on the internet. */
const PROBE_ADDRESSES = [
  "tcp://attacker.example.com:9100",
  "tcp://8.8.8.8:9100",
  "tcp://[2001:4860:4860::8888]:9101",
  "\\\\attacker.example.com\\x",
  "\\\\203.0.113.9\\Receipt",
];

test("a network printer is on this desk's own network, on a raw printing port; never a host name", () => {
  for (const ok of [
    "tcp://10.0.0.21:9100",
    "tcp://10.0.0.21:9101",
    "tcp://172.16.0.5:9102",
    "tcp://172.31.255.254:9103",
    "tcp://192.168.1.50:9100",
    "tcp://169.254.10.10:9100",
    "tcp://127.0.0.1:9100",
    "tcp://localhost:9100",
    "tcp://[fd00::21]:9100",
    "tcp://[fe80::1]:9100",
    "tcp://[::1]:9100",
    "tcp://[::ffff:10.0.0.1]:9100",
  ])
    for (const platform of PLATFORMS)
      assert.equal(isDesktopPrinterAddress(ok, platform), true, `${ok} on ${platform}`);
  for (const no of [
    "",
    "tcp://10.0.0.21:22",
    "tcp://10.0.0.21:80",
    "tcp://10.0.0.21:9104",
    "tcp://bad host:9100",
    "tcp://printer.local:9103",
    "tcp://desk-printer:9100",
    "tcp://11.0.0.1:9100",
    "tcp://172.32.0.1:9100",
    "tcp://100.64.0.1:9100",
    "tcp://0.0.0.0:9100",
    "tcp://255.255.255.255:9100",
    "tcp://224.0.0.1:9100",
    "tcp://0x08080808:9100",
    "tcp://134744072:9100",
    "tcp://010.0.0.1:9100",
    "tcp://10.1:9100",
    "tcp://[::ffff:8.8.8.8]:9100",
    "tcp://[2001:db8::1]:9100",
    "tcp://[::]:9100",
    "tcp://10.0.0.21:9100@8.8.8.8:9100",
    "tcp://LOCALHOST:9100",
  ])
    for (const platform of PLATFORMS)
      assert.equal(isDesktopPrinterAddress(no, platform), false, `${no} on ${platform}`);
});

test("a device path is for macOS and Linux, a printer share for Windows on localhost or a private address", () => {
  assert.equal(isDesktopPrinterAddress("/dev/usb/lp0", "linux"), true);
  assert.equal(isDesktopPrinterAddress("/dev/cu.usbserial-1410", "darwin"), true);
  assert.equal(isDesktopPrinterAddress("/dev/usb/lp0", "win32"), false);
  for (const share of [
    "\\\\localhost\\Receipt",
    "\\\\192.168.1.20\\Receipt",
    "\\\\10.0.0.5\\Label_1",
  ]) {
    assert.equal(isDesktopPrinterAddress(share, "win32"), true, share);
    assert.equal(isDesktopPrinterAddress(share, "darwin"), false, share);
    assert.equal(isDesktopPrinterAddress(share, "linux"), false, share);
  }
  for (const share of [
    "\\\\desk-pc\\Receipt",
    "\\\\desk-01.local\\Receipt",
    "\\\\8.8.8.8\\Receipt",
    "\\\\100.64.0.1\\Receipt",
    "\\\\?\\UNC\\attacker\\x",
    "\\\\localhost",
  ])
    assert.equal(isDesktopPrinterAddress(share, "win32"), false, share);
  for (const other of ["/etc/passwd", "C:\\x", "//attacker/x", "printer"])
    for (const platform of PLATFORMS)
      assert.equal(isDesktopPrinterAddress(other, platform), false, `${other} on ${platform}`);
});

test("every address the h2 verify probe got accepted is refused, on every platform and as settings", () => {
  for (const address of PROBE_ADDRESSES) {
    for (const platform of PLATFORMS)
      assert.equal(isDesktopPrinterAddress(address, platform), false, `${address} on ${platform}`);
    for (const device of ["receiptPrinter", "labelPrinter"]) {
      const driver = device === "receiptPrinter" ? "escpos" : "zpl";
      assert.equal(
        parseDeskDevices({ [device]: { enabled: true, driver, address } }),
        null,
        `${device} ${address}`,
      );
    }
  }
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
