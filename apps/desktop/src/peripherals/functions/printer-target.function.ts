// Academorix file contract:
// Purpose: reads where a printer address points: the host and port of a network printer (`tcp://<host>:<port>`) and
//          the host of a Windows printer share (`\\<host>\<printer>`). The address check and the send read the same
//          parse, so the host that was checked is the host that is reached.
// Boundary: pure; answers null when the address is not of that form. Checks nothing: `isDesktopPrinterAddress` and
//           `sendToPrinter` decide what may be reached.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (HIGH: renderer content never reaches more than the printer); README "Desk hardware".

/** A network printer's host (an IPv6 address without brackets) and port. */
export interface TcpTarget {
  readonly host: string;
  readonly port: number;
}

/**
 * The host and port of a `tcp://` address, or null.
 *
 * @example
 * tcpTargetOf("tcp://[fd00::21]:9101"); // { host: "fd00::21", port: 9101 }
 * tcpTargetOf("/dev/usb/lp0"); // null
 */
export function tcpTargetOf(address: string): TcpTarget | null {
  if (!address.startsWith("tcp://")) return null;
  try {
    const url = new URL(address);
    return { host: url.hostname.replaceAll(/^\[|\]$/g, ""), port: Number(url.port) };
  } catch {
    return null;
  }
}

/**
 * The host of a Windows printer share, or null.
 *
 * @example
 * shareHostOf("\\\\192.168.1.20\\Receipt"); // "192.168.1.20"
 * shareHostOf("tcp://10.0.0.21:9100"); // null
 */
export function shareHostOf(address: string): string | null {
  if (!address.startsWith("\\\\")) return null;
  const end = address.indexOf("\\", 2);
  return end > 2 ? address.slice(2, end) : null;
}
