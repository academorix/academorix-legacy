// Academorix file contract:
// Purpose: the ESC/POS receipt printer and ZPL label printer drivers over fake sockets and devices: the bytes sent, the
//          printer named back, the drawer kick, the refusals (no answer, a timeout, denied access, a missing device, a
//          file that is not a printer, a port that is not a printing port, a host on the internet), and the shared
//          port test of @academorix/peripherals for the receipt printer, the label printer and the drawer through the
//          printer.
// Boundary: fakes only (fake-printer-io.fixture.ts); no network, no device, no Electron.
// Runtime: node --test.
// Governing contract: ACA-2792 (driver tests with fake sockets and files; one shared port test).

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createPeripherals,
  deviceConfigsSchema,
  LabelFormat,
  type AcademySwitches,
  type Label,
} from "@academorix/peripherals";
import { escposReceipt, zplRaster } from "@academorix/peripherals/drivers";
import { portContractCases } from "@academorix/peripherals/testing";

import { fakePrinter, type FakePrinterOptions } from "../../__tests__/fake-printer-io.fixture.ts";
import { createKeyRelay } from "../../functions/key-relay.function.ts";
import { desktopPeripheralsProvider } from "../../functions/desktop-peripherals-provider.function.ts";
import { EscposReceiptPrinterDriver } from "../escpos-receipt-printer.driver.ts";
import { ZplLabelPrinterDriver } from "../zpl-label-printer.driver.ts";

const NET = { address: "tcp://10.0.0.21:9100" };
const DEVICE = { address: "/dev/usb/lp0" };
const bytesOf = (text: string) => [...new TextEncoder().encode(text)];
const unavailable = { ok: false, error: { code: "unavailable", capability: "print" } };
const denied = { ok: false, error: { code: "permission_denied", capability: "print" } };

test("a receipt goes to the network printer as ESC/POS text and names the printer and order back", async () => {
  const p = fakePrinter();
  const printer = new EscposReceiptPrinterDriver(NET, p.io);
  const printed = await printer.print({ orderId: "pay_1", lines: ["Total AED 120.00"] });
  assert.deepEqual(printed, { ok: true, data: { printer: NET.address, orderId: "pay_1" } });
  assert.deepEqual(p.connects, [{ host: "10.0.0.21", port: 9100 }]);
  assert.deepEqual(p.sent[0]?.bytes, [...escposReceipt(["Total AED 120.00"])]);
});

test("a bracketed IPv6 printer is reached on its host without brackets", async () => {
  const p = fakePrinter();
  await new EscposReceiptPrinterDriver({ address: "tcp://[fd00::21]:9101" }, p.io).probe();
  assert.deepEqual(p.connects, [{ host: "fd00::21", port: 9101 }]);
});

test("the drawer kick is the ESC/POS pulse on pin 2 or pin 5", async () => {
  const p = fakePrinter();
  const printer = new EscposReceiptPrinterDriver(NET, p.io);
  assert.deepEqual(await printer.kickDrawer(2), { ok: true, data: undefined });
  assert.deepEqual(await printer.kickDrawer(5), { ok: true, data: undefined });
  assert.deepEqual(
    p.sent.map((s) => s.bytes),
    [
      [27, 112, 0, 25, 250],
      [27, 112, 1, 25, 250],
    ],
  );
});

test("a receipt goes to a printer device: opened, written, closed", async () => {
  const p = fakePrinter();
  const printed = await new EscposReceiptPrinterDriver(DEVICE, p.io).print({
    orderId: "pay_2",
    lines: ["Paid"],
  });
  assert.equal(printed.ok, true);
  assert.deepEqual(p.written, [{ path: "/dev/usb/lp0", bytes: [...escposReceipt(["Paid"])] }]);
  assert.deepEqual(p.opened, [{ path: "/dev/usb/lp0", closed: true }]);
});

test("refusals are values: no answer, a timeout, denied access, a missing device, a file under /dev", async () => {
  const job = { orderId: "pay_3", lines: ["x"] };
  const cases: [FakePrinterOptions, typeof NET, unknown][] = [
    [{ connectError: "ECONNREFUSED" }, NET, unavailable],
    [{ silent: true }, NET, unavailable],
    [{ connectError: "EACCES" }, NET, denied],
    [{ connectError: "EPERM" }, NET, denied],
    [{ openError: "ENOENT" }, DEVICE, unavailable],
    [{ openError: "EACCES" }, DEVICE, denied],
  ];
  for (const [options, config, expected] of cases) {
    const printer = new EscposReceiptPrinterDriver(config, fakePrinter(options).io);
    assert.deepEqual(await printer.print(job), expected, JSON.stringify(options));
  }
  const notDevice = fakePrinter({ characterDevice: false });
  assert.deepEqual(
    await new EscposReceiptPrinterDriver(DEVICE, notDevice.io).print(job),
    unavailable,
  );
  assert.deepEqual(notDevice.written, []);
  assert.deepEqual(notDevice.opened, [{ path: "/dev/usb/lp0", closed: true }]);
});

test("a config main may not use refuses every call before any connection", async () => {
  for (const config of [
    { address: "" },
    { address: "tcp://10.0.0.21:22" },
    { address: "tcp://10.0.0.21:6379" },
    { address: "/etc/passwd" },
    { address: "/dev/sda" },
    { address: "\\\\.\\PhysicalDrive0" },
    { address: "tcp://attacker.example.com:9100" },
    { address: "tcp://8.8.8.8:9100" },
    { address: "tcp://[2001:4860:4860::8888]:9101" },
    { address: "\\\\attacker.example.com\\x" },
    { address: "\\\\203.0.113.9\\Receipt" },
    {},
    null,
  ]) {
    const p = fakePrinter();
    const receipt = new EscposReceiptPrinterDriver(config, p.io);
    const label = new ZplLabelPrinterDriver(config, p.io);
    assert.deepEqual(await receipt.probe(), unavailable, JSON.stringify(config));
    assert.deepEqual(await receipt.kickDrawer(2), unavailable);
    assert.deepEqual(await label.probe(), unavailable);
    assert.deepEqual(p.connects, []);
    assert.deepEqual(p.opened, []);
  }
});

test("a ZPL label gets its copies before its last ^XZ, in any case; a raster label is a ZPL graphic", async () => {
  const p = fakePrinter();
  const printer = new ZplLabelPrinterDriver(NET, p.io);
  const zpl = await printer.print({
    jobId: "kit_12",
    copies: 2,
    format: LabelFormat.Zpl,
    zpl: "^XA^FO20,20^FDKit 12^FS^XZ",
  });
  assert.deepEqual(zpl, { ok: true, data: { printer: NET.address, jobId: "kit_12" } });
  assert.deepEqual(p.sent[0]?.bytes, bytesOf("^XA^FO20,20^FDKit 12^FS^PQ2^XZ"));
  await printer.print({
    jobId: "kit_13",
    copies: 3,
    format: LabelFormat.Zpl,
    zpl: "^xa^fdA^fs^xz",
  });
  assert.deepEqual(p.sent[1]?.bytes, bytesOf("^xa^fdA^fs^PQ3^xz"));
  const raster = { width: 8, height: 1, data: Uint8Array.of(0xff) };
  await printer.print({ jobId: "kit_14", copies: 1, format: LabelFormat.Raster, raster });
  assert.deepEqual(p.sent[2]?.bytes, bytesOf(zplRaster(raster, 1)));
});

test("the label printer refuses like the receipt printer", async () => {
  const label: Label = { jobId: "j", copies: 1, format: LabelFormat.Zpl, zpl: "^XA^XZ" };
  const refused = new ZplLabelPrinterDriver(NET, fakePrinter({ connectError: "ECONNREFUSED" }).io);
  assert.deepEqual(await refused.print(label), unavailable);
  const deniedPrinter = new ZplLabelPrinterDriver(DEVICE, fakePrinter({ openError: "EPERM" }).io);
  assert.deepEqual(await deniedPrinter.print(label), denied);
});

/** A desk built by the factory with the desktop drivers over `io`. */
function desk(switches: AcademySwitches, devices: unknown, options: FakePrinterOptions = {}) {
  return createPeripherals({
    platform: "desktop",
    devices: deviceConfigsSchema.parse(devices),
    academySwitches: switches,
    provider: desktopPeripheralsProvider({
      io: fakePrinter(options).io,
      keys: createKeyRelay().source,
      now: () => 0,
    }),
  });
}

const PRINTER_AND_DRAWER = {
  receiptPrinter: { enabled: true, driver: "escpos", address: NET.address },
  cashDrawer: { enabled: true, driver: "printer_kick", pin: 2 },
};
const ALL_ON: AcademySwitches = { receiptPrinter: true, cashDrawer: true, labelPrinter: true };

for (const c of portContractCases({
  receiptPrinter: {
    make: () => new EscposReceiptPrinterDriver(NET, fakePrinter().io),
    makeAbsent: () =>
      new EscposReceiptPrinterDriver(NET, fakePrinter({ connectError: "ECONNREFUSED" }).io),
  },
  labelPrinter: {
    make: () => new ZplLabelPrinterDriver(NET, fakePrinter().io),
    makeAbsent: () => new ZplLabelPrinterDriver(NET, fakePrinter({ silent: true }).io),
  },
  cashDrawer: {
    make: () => desk(ALL_ON, PRINTER_AND_DRAWER).cashDrawer,
    makeAbsent: () => desk(ALL_ON, PRINTER_AND_DRAWER, { connectError: "ECONNREFUSED" }).cashDrawer,
  },
  desk: {
    makeDrawerOff: () => desk({ receiptPrinter: true, cashDrawer: false }, PRINTER_AND_DRAWER),
  },
}))
  test(`shared port test (desktop): ${c.name}`, c.run);
