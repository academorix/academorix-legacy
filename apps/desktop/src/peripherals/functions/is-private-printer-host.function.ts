// Academorix file contract:
// Purpose: whether a printer host is on this desk's own network: `localhost`, or an IP address inside
//          `PRIVATE_PRINTER_NETWORKS` (loopback, RFC 1918, link-local, IPv6 ULA). A host name is never one: resolving it
//          would let a page-chosen name reach a DNS server, and its address could change between the check and the
//          connection.
// Boundary: pure over a fixed list (node:net `isIP` and `BlockList`, no lookup, no connection). An IPv4-mapped IPv6
//           address counts as its IPv4 address.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (HIGH: renderer content never reaches more than the printer); README "Desk hardware".

import { BlockList, isIP } from "node:net";

import { PRIVATE_PRINTER_NETWORKS } from "../constants/peripherals.constant.ts";

/** The private networks, as one list `check` reads. */
const PRIVATE = new BlockList();
for (const network of PRIVATE_PRINTER_NETWORKS)
  PRIVATE.addSubnet(network.address, network.prefix, network.family);

/**
 * True when `host` (without brackets) is `localhost` or a private IP address.
 *
 * @example
 * isPrivatePrinterHost("192.168.1.20"); // true
 * isPrivatePrinterHost("fd00::21"); // true
 * isPrivatePrinterHost("8.8.8.8"); // false: on the internet
 * isPrivatePrinterHost("printer.example.com"); // false: a name, never resolved
 */
export function isPrivatePrinterHost(host: string): boolean {
  if (host === "localhost") return true;
  const family = isIP(host);
  if (family === 4) return PRIVATE.check(host, "ipv4");
  if (family === 6) return PRIVATE.check(host, "ipv6");
  return false;
}
