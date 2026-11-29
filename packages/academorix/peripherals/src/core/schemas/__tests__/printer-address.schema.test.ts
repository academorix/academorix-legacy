import { describe, expect, it } from "vitest";

import { printerAddressSchema } from "../printer-address.schema";

describe("printerAddressSchema", () => {
  it("takes empty, a network printer, a printer device and a Windows share", () => {
    for (const address of [
      "",
      "tcp://10.0.0.20:9100",
      "tcp://printer.local:9100",
      "tcp://[fe80::1]:9100",
      "/dev/usb/lp0",
      "/dev/lp0",
      "/dev/usblp1",
      "/dev/ttyUSB0",
      "/dev/ttyACM12",
      "/dev/ttyS3",
      "/dev/rfcomm0",
      "/dev/cu.usbserial-1410",
      "/dev/tty.Bluetooth-Printer",
      "\\\\localhost\\Receipt Printer",
      "\\\\desk-01.local\\Receipt",
      "\\\\10.0.0.5\\Label_1",
      "\\\\PRINTSRV\\CONSOLE",
      "\\\\PRINTSRV\\COM10",
    ])
      expect(printerAddressSchema.safeParse(address).success).toBe(true);
  });

  it("refuses any other path (any other file under /dev too), a bad port and anything else", () => {
    for (const address of [
      "/etc/passwd",
      "/dev/../etc/passwd",
      "/dev/usb/../../etc/shadow",
      "/tmp/x",
      "/dev/shm/evil",
      "/dev/fd/3",
      "/dev/stdout",
      "/dev/stderr",
      "/dev/sda",
      "/dev/mem",
      "/dev/null",
      "/dev/tty",
      "/dev/tty1",
      "/dev/lp",
      "/dev/lp0/x",
      "/dev/usb/lp0/../../sda",
      "/dev/cu.",
      "/dev/cu.x/../sda",
      "/dev/ttyUSB0 ",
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

  it("refuses the Windows device namespace and DOS device names: never a disk, the console or a port by name", () => {
    for (const address of [
      "\\\\.\\PhysicalDrive0",
      "\\\\.\\HarddiskVolume1",
      "\\\\.\\CON",
      "\\\\.\\COM1",
      "\\\\.\\LPT1",
      "\\\\?\\C:\\x",
      "\\\\..\\x",
      "\\\\-\\x",
      "\\\\host-\\x",
      "\\\\-host\\x",
      "\\\\.host\\x",
      "\\\\localhost\\..",
      "\\\\localhost\\.x",
      "\\\\localhost\\ x",
      "\\\\localhost\\CON",
      "\\\\localhost\\con",
      "\\\\localhost\\NUL.txt",
      "\\\\localhost\\PRN",
      "\\\\localhost\\AUX",
      "\\\\localhost\\COM1",
      "\\\\localhost\\LPT9 .x",
      "\\\\localhost\\Receipt\\x",
      "\\\\localhost\\C$",
    ])
      expect(printerAddressSchema.safeParse(address).success).toBe(false);
  });
});
