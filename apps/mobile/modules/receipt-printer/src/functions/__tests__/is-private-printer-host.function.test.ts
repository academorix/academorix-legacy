/**
 * Purpose: unit tests of `isPrivatePrinterHost`: the private IPv4 and IPv6 ranges are the desk's network; public
 *          addresses, host names, malformed addresses and octal-looking parts are not.
 * Boundary: test only.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (HIGH: the desk's printer and nothing else).
 */
import { describe, expect, it } from "vitest";

import { isPrivatePrinterHost } from "../is-private-printer-host.function";

describe("isPrivatePrinterHost", () => {
  it("accepts loopback, RFC 1918 and link-local IPv4 addresses", () => {
    for (const host of [
      "10.0.0.20",
      "10.255.255.255",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.20",
      "169.254.10.2",
      "127.0.0.1",
    ])
      expect(isPrivatePrinterHost(host), host).toBe(true);
  });

  it("refuses public IPv4 addresses and the edges of the private ranges", () => {
    for (const host of [
      "8.8.8.8",
      "172.15.0.1",
      "172.32.0.1",
      "192.169.0.1",
      "11.0.0.1",
      "0.0.0.0",
      "255.255.255.255",
    ])
      expect(isPrivatePrinterHost(host), host).toBe(false);
  });

  it("accepts IPv6 loopback, link-local, unique local and IPv4-mapped private addresses", () => {
    for (const host of [
      "::1",
      "fe80::1",
      "FE80::abcd:1",
      "fd00::21",
      "fc00:1:2:3:4:5:6:7",
      "::ffff:192.168.1.20",
      "::ffff:c0a8:0114",
    ])
      expect(isPrivatePrinterHost(host), host).toBe(true);
  });

  it("refuses public, unspecified, mapped public and malformed IPv6 addresses", () => {
    for (const host of [
      "2001:db8::1",
      "::",
      "::ffff:8.8.8.8",
      "fe80::1::2",
      "fd00:::1",
      "1:2:3:4:5:6:7:8:9",
      "fd00::12345",
      "gggg::1",
    ])
      expect(isPrivatePrinterHost(host), host).toBe(false);
  });

  it("refuses host names, empty text, out-of-range and octal-looking IPv4 parts", () => {
    for (const host of [
      "printer.local",
      "localhost",
      "",
      "10.0.0.256",
      "010.0.0.1",
      "10.0.0",
      "10.0.0.1.2",
    ])
      expect(isPrivatePrinterHost(host), host).toBe(false);
  });
});
