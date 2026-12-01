// Academorix file contract:
// Purpose: `sendToPrinter`, the one way main sends bytes to a printer: a network printer (`tcp://<host>:<port>`, a raw
//          printing port) or an existing printer device (`/dev/usb/lp0`, `\\<host>\<printer>`), resolving once the bytes
//          are flushed. The receipt and label drivers share it. Copied from Stackra (see apps/desktop/NOTICE).
// Boundary: over an injected `PrinterIo` (node:net and node:fs in main; fakes in tests); no native module. The last
//           gate before the network: a network printer or a share whose host is not `localhost` or a private address
//           rejects with `ENOTLOCAL`, and any other path not under /dev with `ENODEV`, before any connection or open
//           (the address check already refused both; this holds for any other caller). A device is opened for writing without creating it, and a path under /dev must be a
//           character device. A refused connection, a timeout, a missing path or a non-device rejects with an error
//           whose `code` the driver turns into a refusal. Never logs an address or the bytes.
// Runtime: Electron main process.
// Governing contract: Stackra ADR 0339 decision 5 (printers through main), ADR 0253 decisions 2 to 4; ACA-2792.

import { PRINTER_TIMEOUT_MS } from "../constants/peripherals.constant.ts";
import type { PrinterIo } from "../types/printer-io.type.ts";
import { isPrivatePrinterHost } from "./is-private-printer-host.function.ts";
import { shareHostOf, tcpTargetOf } from "./printer-target.function.ts";

/** An error with the Node-style `code` the drivers read. */
function coded(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

/** The error of a host that is not on this desk's own network. */
function notLocal(): Error {
  return coded("the printer is not on this desk's network", "ENOTLOCAL");
}

/** Sends `bytes` to a network printer and resolves once they are flushed. */
async function sendOverTcp(address: string, bytes: Uint8Array, io: PrinterIo): Promise<void> {
  const target = tcpTargetOf(address);
  if (target === null || !isPrivatePrinterHost(target.host)) throw notLocal();
  await new Promise<void>((resolve, reject) => {
    const socket = io.connect(target.host, target.port);
    socket.setTimeout(PRINTER_TIMEOUT_MS, () =>
      socket.destroy(coded("the printer did not answer in time", "ETIMEDOUT")),
    );
    // Every error, not only the first: a reset after the timeout must not reach main as an unhandled event.
    socket.onError(reject);
    socket.onConnect(() => socket.end(bytes, () => resolve()));
  });
}

/** Writes `bytes` to an existing printer device. */
async function sendToDevice(path: string, bytes: Uint8Array, io: PrinterIo): Promise<void> {
  const shareHost = shareHostOf(path);
  if (shareHost !== null) {
    if (!isPrivatePrinterHost(shareHost)) throw notLocal();
  } else if (!path.startsWith("/dev/")) throw coded("not a printer device", "ENODEV");
  const device = await io.open(path);
  try {
    if (path.startsWith("/dev/") && !(await device.isCharacterDevice()))
      throw coded("not a printer device", "ENODEV");
    await device.write(bytes);
  } finally {
    await device.close();
  }
}

/**
 * Sends `bytes` to the printer at `address`.
 *
 * @example
 * await sendToPrinter("tcp://10.0.0.21:9100", escposReceipt(["Total 12.00"]), nodePrinterIo);
 * @throws the error of the connection or the device (`ECONNREFUSED`, `EACCES`, `ENOENT`, `ETIMEDOUT`, `ENODEV`), or
 *         `ENOTLOCAL` for a host that is not `localhost` or a private address.
 */
export async function sendToPrinter(
  address: string,
  bytes: Uint8Array,
  io: PrinterIo,
): Promise<void> {
  if (address.startsWith("tcp://")) await sendOverTcp(address, bytes, io);
  else await sendToDevice(address, bytes, io);
}
