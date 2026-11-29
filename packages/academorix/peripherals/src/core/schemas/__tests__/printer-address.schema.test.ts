import { describe, expect, it } from "vitest";

import { printerAddressSchema } from "../printer-address.schema";

describe("printerAddressSchema", () => {
  it("takes empty, a network printer, a /dev path and a Windows share", () => {
    for (const address of [
      "",
      "tcp://10.0.0.20:9100",
      "tcp://printer.local:9100",
      "tcp://[fe80::1]:9100",
      "/dev/usb/lp0",
      "/dev/cu.usbserial-1410",
      "\\\\localhost\\Receipt Printer",
    ])
      expect(printerAddressSchema.safeParse(address).success).toBe(true);
  });

  it("refuses any other path, a bad port and anything else", () => {
    for (const address of [
      "/etc/passwd",
      "/dev/../etc/passwd",
      "/dev/usb/../../etc/shadow",
      "/tmp/x",
      "C:\\Windows\\win.ini",
      "tcp://10.0.0.20:0",
      "tcp://10.0.0.20:70000",
      "tcp://user@10.0.0.20:9100",
      "tcp://10.0.0.20",
      "http://10.0.0.20:9100",
      "tcp://10.0.0.20:9100/path",
      "x".repeat(300),
    ])
      expect(printerAddressSchema.safeParse(address).success).toBe(false);
  });
});
