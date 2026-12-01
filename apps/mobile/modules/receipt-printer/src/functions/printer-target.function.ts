/**
 * Purpose: `printerTarget`, the vendor SDK's target string for a vendor and the desk's printer address: empty for a
 *          built-in printer, the prefixed host of a `tcp://<private IP>:<port>` address for a network printer (Epson
 *          `TCP:10.0.0.20`, Star `10.0.0.20`, an IPv6 host in brackets).
 * Boundary: pure. A network vendor answers `undefined` (every call then refuses) for no address, a device path, a
 *           Windows share, a host name or an IP address off the desk's own network (`isPrivatePrinterHost`): Epson and
 *           Star work over TCP only, and Bluetooth and USB targets are not built. The port is not passed: both SDKs use
 *           the printer's own port.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (Epson and Star over TCP only; HIGH: the desk's printer and nothing else);
 *                     ADR 0052 (copied from Stackra native-receipt-printer `src/core/functions/printer-target.function.ts`,
 *                     see NOTICE).
 */
import type { ReceiptPrinterVendor } from "../types/receipt-printer-vendor.type";
import { isPrivatePrinterHost } from "./is-private-printer-host.function";

/** A network address with an IP host: `tcp://<IPv4>:<port>` or `tcp://[<IPv6>]:<port>`. */
const NETWORK_ADDRESS = /^tcp:\/\/(\d{1,3}(?:\.\d{1,3}){3}|\[[0-9A-Fa-f:.]+\]):\d{1,5}$/;

/**
 * The SDK target of `vendor`'s printer at `address`, or `undefined` when it may not be reached from it.
 *
 * @example
 * printerTarget(RECEIPT_PRINTER_VENDORS.epson, "tcp://10.0.0.20:9100"); // "TCP:10.0.0.20"
 * printerTarget(RECEIPT_PRINTER_VENDORS.star, "tcp://8.8.8.8:9100"); // undefined: not the desk's network
 */
export function printerTarget(vendor: ReceiptPrinterVendor, address: string): string | undefined {
  if (vendor.reach === "built-in") return "";
  const host = NETWORK_ADDRESS.exec(address)?.[1];
  if (host === undefined) return undefined;
  const bare = host.startsWith("[") ? host.slice(1, -1) : host;
  return isPrivatePrinterHost(bare) ? `${vendor.targetPrefix}${host}` : undefined;
}
