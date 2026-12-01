/**
 * Purpose: unit tests of `printerTarget`: a built-in printer's empty target, each network vendor's spelling of a private
 *          `tcp://` address (IPv4 and bracketed IPv6), and no target for anything else.
 * Boundary: test only.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (Epson and Star over TCP only); ADR 0052 (Stackra's `printerTarget` tests, see
 *                     NOTICE).
 */
import { describe, expect, it } from "vitest";

import { RECEIPT_PRINTER_VENDORS } from "../../constants/receipt-printer-vendors.constant";
import { printerTarget } from "../printer-target.function";

const { epson, star, sunmi, pax } = RECEIPT_PRINTER_VENDORS;

describe("printerTarget", () => {
  it("is empty for a built-in printer, whatever the address", () => {
    expect(printerTarget(sunmi, "")).toBe("");
    expect(printerTarget(pax, "tcp://8.8.8.8:9100")).toBe("");
  });

  it("spells a private network host the vendor's way", () => {
    expect(printerTarget(epson, "tcp://10.0.0.20:9100")).toBe("TCP:10.0.0.20");
    expect(printerTarget(star, "tcp://192.168.1.20:9100")).toBe("192.168.1.20");
    expect(printerTarget(star, "tcp://[fe80::1]:9100")).toBe("[fe80::1]");
    expect(printerTarget(epson, "tcp://[fd00::21]:9101")).toBe("TCP:[fd00::21]");
  });

  it("has no target for no address, a device path, a share, a host name or a public address", () => {
    for (const address of [
      "",
      "/dev/usb/lp0",
      "\\\\localhost\\Receipt",
      "tcp://receipt.local:9100",
      "tcp://8.8.8.8:9100",
      "tcp://[2001:db8::1]:9100",
    ]) {
      expect(printerTarget(epson, address), address).toBeUndefined();
      expect(printerTarget(star, address), address).toBeUndefined();
    }
  });
});
