/**
 * Purpose: proves `VendorReceiptPrinterDriver` for each vendor family: it prints printable ASCII text and pulses the
 *          drawer through the module at the vendor's target, prints a raster receipt (Arabic) as its packed rows, and
 *          refuses with capability `print` (never a throw, never a module call it should not make) without the module,
 *          for a config that reaches no printer, for an invalid receipt or a raster wider than the paper, out of paper,
 *          on a fault and when the module rejects.
 * Boundary: test only; a recording stand-in module replays the vendors' documented status codes.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (driver tests with mocked native modules; the Arabic raster path); ADR 0052
 *                     (the cases of Stackra's per-vendor driver tests, see NOTICE).
 */
import { describe, expect, it } from "vitest";

import {
  fakeReceiptPrinterModule,
  RECEIPT_PRINTER_STATUS,
} from "../../__tests__/receipt-printer-sdk.fixture";
import { VendorReceiptPrinterDriver } from "../vendor-receipt-printer.driver";

const REFUSED = { ok: false, error: { code: "unavailable", capability: "print" } };
const DONE = { ok: true, data: undefined };

/** The network families and the SDK target each spells for 10.0.0.20. */
const NETWORK: ReadonlyArray<readonly ["epson" | "star", string]> = [
  ["epson", "TCP:10.0.0.20"],
  ["star", "10.0.0.20"],
];

/** The built-in families. */
const BUILT_IN: ReadonlyArray<"sunmi" | "pax"> = ["sunmi", "pax"];

/** An enabled receipt printer config. */
const config = (driver: string, address = "", paperWidthDots = 576) => ({
  enabled: true,
  driver,
  address,
  paperWidthDots,
});

describe("VendorReceiptPrinterDriver: Epson and Star over TCP", () => {
  for (const [vendor, target] of NETWORK) {
    const status = RECEIPT_PRINTER_STATUS[vendor];

    it(`${vendor}: refuses without the module`, async () => {
      const printer = new VendorReceiptPrinterDriver(config(vendor, "tcp://10.0.0.20:9100"), null);
      expect(await printer.probe()).toEqual(REFUSED);
      expect(await printer.print({ orderId: "ord_1", lines: ["x"] })).toEqual(REFUSED);
      expect(await printer.kickDrawer(2)).toEqual(REFUSED);
    });

    it(`${vendor}: refuses a printer that is not a private IP over TCP, before calling the module`, async () => {
      const module = fakeReceiptPrinterModule(status.ready);
      for (const address of [
        "/dev/usb/lp0",
        "\\\\localhost\\Receipt",
        "tcp://receipt.local:9100",
        "tcp://8.8.8.8:9100",
        "tcp://[2001:db8::1]:9100",
      ]) {
        const printer = new VendorReceiptPrinterDriver(config(vendor, address), module);
        expect(await printer.probe()).toEqual(REFUSED);
        expect(await printer.print({ orderId: "ord_1", lines: ["x"] })).toEqual(REFUSED);
        expect(await printer.kickDrawer(2)).toEqual(REFUSED);
      }
      expect(
        await new VendorReceiptPrinterDriver({ enabled: true, driver: vendor }, module).probe(),
      ).toEqual(REFUSED);
      expect(module.status).not.toHaveBeenCalled();
      expect(module.printLines).not.toHaveBeenCalled();
      expect(module.kickDrawer).not.toHaveBeenCalled();
    });

    it(`${vendor}: prints printable ASCII text and pulses the pin on a ready printer`, async () => {
      const module = fakeReceiptPrinterModule(status.ready);
      const printer = new VendorReceiptPrinterDriver(
        config(vendor, "tcp://10.0.0.20:9100"),
        module,
      );
      expect(await printer.probe()).toEqual(DONE);
      expect(
        await printer.print({ orderId: "ord_1", lines: ["Total AED 12.00", "Café x2"] }),
      ).toEqual({
        ok: true,
        data: { printer: vendor, orderId: "ord_1" },
      });
      expect(module.status).toHaveBeenCalledWith(vendor, target);
      expect(module.printLines).toHaveBeenCalledWith(vendor, target, [
        "Total AED 12.00",
        "Caf? x2",
      ]);
      expect(module.printRaster).not.toHaveBeenCalled();
      expect(await printer.kickDrawer(5)).toEqual(DONE);
      expect(module.kickDrawer).toHaveBeenCalledWith(vendor, target, 5);
    });

    it(`${vendor}: reaches a private IPv6 printer at its bracketed host`, async () => {
      const module = fakeReceiptPrinterModule(status.ready);
      await new VendorReceiptPrinterDriver(config(vendor, "tcp://[fd00::21]:9100"), module).probe();
      expect(module.status).toHaveBeenCalledWith(
        vendor,
        `${vendor === "epson" ? "TCP:" : ""}[fd00::21]`,
      );
    });

    it(`${vendor}: refuses on a printer fault and when the module rejects`, async () => {
      const module = fakeReceiptPrinterModule(status.fault);
      const printer = new VendorReceiptPrinterDriver(
        config(vendor, "tcp://10.0.0.20:9100"),
        module,
      );
      expect(await printer.print({ orderId: "ord_1", lines: [] })).toEqual(REFUSED);
      expect(module.printLines).not.toHaveBeenCalled();
      module.kickDrawer.mockRejectedValueOnce(new Error("offline"));
      expect(await printer.kickDrawer(2)).toEqual(REFUSED);
      module.status.mockRejectedValueOnce(new Error("no route"));
      expect(await printer.probe()).toEqual(REFUSED);
    });
  }
});

describe("VendorReceiptPrinterDriver: the Sunmi and PAX built-in printers", () => {
  for (const vendor of BUILT_IN) {
    const status = RECEIPT_PRINTER_STATUS[vendor];

    it(`${vendor}: refuses without the module`, async () => {
      const printer = new VendorReceiptPrinterDriver(config(vendor), null);
      expect(await printer.probe()).toEqual(REFUSED);
      expect(await printer.kickDrawer(2)).toEqual(REFUSED);
    });

    it(`${vendor}: prints and kicks the drawer with an empty target, whatever the address`, async () => {
      const module = fakeReceiptPrinterModule(status.ready);
      const printer = new VendorReceiptPrinterDriver(
        config(vendor, "tcp://10.0.0.20:9100"),
        module,
      );
      expect(await printer.print({ orderId: "ord_1", lines: ["Total 12.00"] })).toEqual({
        ok: true,
        data: { printer: vendor, orderId: "ord_1" },
      });
      expect(module.printLines).toHaveBeenCalledWith(vendor, "", ["Total 12.00"]);
      expect(await printer.kickDrawer(5)).toEqual(DONE);
      expect(module.kickDrawer).toHaveBeenCalledWith(vendor, "", 5);
    });

    it(`${vendor}: refuses out of paper, on a fault and when the module rejects the print`, async () => {
      for (const code of [status.outOfPaper, status.fault]) {
        const module = fakeReceiptPrinterModule(code);
        expect(
          await new VendorReceiptPrinterDriver(config(vendor), module).print({
            orderId: "ord_1",
            lines: [],
          }),
        ).toEqual(REFUSED);
        expect(module.printLines).not.toHaveBeenCalled();
      }
      const module = fakeReceiptPrinterModule(status.ready);
      module.printLines.mockRejectedValueOnce(new Error("paper jam"));
      expect(
        await new VendorReceiptPrinterDriver(config(vendor), module).print({
          orderId: "ord_1",
          lines: ["x"],
        }),
      ).toEqual(REFUSED);
    });
  }
});

describe("VendorReceiptPrinterDriver: what it refuses to send", () => {
  it("refuses a driver that is not a phone vendor and a config that fails its schema", async () => {
    const module = fakeReceiptPrinterModule(RECEIPT_PRINTER_STATUS.star.ready);
    for (const bad of [
      config("escpos", "tcp://10.0.0.20:9100"),
      config("memory"),
      { enabled: true, driver: "star", address: "tcp://10.0.0.20:9100", secret: "x" },
      { enabled: true, driver: "star", address: "tcp://10.0.0.20:9100", paperWidthDots: 500 },
      "star",
      null,
    ])
      expect(await new VendorReceiptPrinterDriver(bad, module).probe()).toEqual(REFUSED);
    expect(module.status).not.toHaveBeenCalled();
  });

  it("refuses a receipt that fails receiptSchema (a control character, a card number, a bad id) before the module", async () => {
    const module = fakeReceiptPrinterModule(RECEIPT_PRINTER_STATUS.star.ready);
    const printer = new VendorReceiptPrinterDriver(config("star", "tcp://10.0.0.20:9100"), module);
    for (const receipt of [
      { orderId: "ord_1", lines: ["open\u001bp\u0000drawer"] },
      { orderId: "ord_1", lines: ["Card 4242 4242 4242 4242"] },
      { orderId: "bad id with spaces", lines: ["x"] },
      { orderId: "ord_1", lines: Array.from({ length: 1001 }, () => "x") },
    ])
      expect(await printer.print(receipt)).toEqual(REFUSED);
    expect(module.status).not.toHaveBeenCalled();
    expect(module.printLines).not.toHaveBeenCalled();
  });
});

describe("VendorReceiptPrinterDriver: the Arabic raster path", () => {
  /** "المجموع" drawn as two rows of 16 dots: the packed rows the screen's drawing gave. */
  const raster = {
    width: 16,
    height: 2,
    data: Uint8Array.of(0b1111_0000, 0b0000_1111, 0xff, 0x00),
  };

  it("prints a raster receipt as its packed rows in base64 and never sends its Arabic lines as text", async () => {
    const module = fakeReceiptPrinterModule(RECEIPT_PRINTER_STATUS.star.ready);
    const printer = new VendorReceiptPrinterDriver(
      config("star", "tcp://192.168.1.20:9100"),
      module,
    );
    expect(
      await printer.print({ orderId: "ord_ar", lines: ["المجموع ١٢٫٠٠ د.إ"], raster }),
    ).toEqual({
      ok: true,
      data: { printer: "star", orderId: "ord_ar" },
    });
    expect(module.printRaster).toHaveBeenCalledWith("star", "192.168.1.20", 16, 2, "8A//AA==");
    expect(module.printLines).not.toHaveBeenCalled();
  });

  it("prints a raster on the built-in printers with an empty target", async () => {
    for (const vendor of BUILT_IN) {
      const module = fakeReceiptPrinterModule(RECEIPT_PRINTER_STATUS[vendor].ready);
      await new VendorReceiptPrinterDriver(config(vendor), module).print({
        orderId: "ord_ar",
        lines: [],
        raster,
      });
      expect(module.printRaster).toHaveBeenCalledWith(vendor, "", 16, 2, "8A//AA==");
    }
  });

  it("prints Arabic lines without a raster as question marks, never as text the vendor font shapes", async () => {
    const module = fakeReceiptPrinterModule(RECEIPT_PRINTER_STATUS.sunmi.ready);
    await new VendorReceiptPrinterDriver(config("sunmi"), module).print({
      orderId: "ord_ar",
      lines: ["شكرا 12"],
    });
    expect(module.printLines).toHaveBeenCalledWith("sunmi", "", ["???? 12"]);
  });

  it("refuses a raster wider than the configured paper, or malformed, before the module", async () => {
    const module = fakeReceiptPrinterModule(RECEIPT_PRINTER_STATUS.sunmi.ready);
    const narrow = new VendorReceiptPrinterDriver(config("sunmi", "", 384), module);
    const wide = { width: 576, height: 1, data: new Uint8Array(72) };
    expect(await narrow.print({ orderId: "ord_ar", lines: [], raster: wide })).toEqual(REFUSED);
    const malformed = { width: 16, height: 2, data: new Uint8Array(3) };
    expect(await narrow.print({ orderId: "ord_ar", lines: [], raster: malformed })).toEqual(
      REFUSED,
    );
    expect(module.status).not.toHaveBeenCalled();
    expect(module.printRaster).not.toHaveBeenCalled();
  });

  it("refuses when the module rejects the raster", async () => {
    const module = fakeReceiptPrinterModule(RECEIPT_PRINTER_STATUS.pax.ready);
    module.printRaster.mockRejectedValueOnce(new Error("out of memory"));
    expect(
      await new VendorReceiptPrinterDriver(config("pax"), module).print({
        orderId: "o",
        lines: [],
        raster,
      }),
    ).toEqual(REFUSED);
  });
});
