// Academorix file contract:
// Purpose: `nodePrinterIo`, the real `PrinterIo`: a TCP connection from node:net and a device opened for writing
//          (never created) from node:fs.
// Boundary: no native add-on (no serialport, node-hid or usb); no address or byte is logged. Which addresses may be
//           reached is decided before this (`printerAddressSchema`, `isDesktopPrinterAddress` and the private-host
//           gate of `sendToPrinter`).
// Runtime: Electron main process.
// Governing contract: ACA-2792 (node:net and node:fs only); Stackra ADR 0253 decision 3.

import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { createConnection } from "node:net";

import type { PrinterIo } from "../types/printer-io.type.ts";

export const nodePrinterIo: PrinterIo = {
  connect(host, port) {
    const socket = createConnection({ host, port });
    return {
      setTimeout: (ms, onTimeout) => {
        socket.setTimeout(ms, onTimeout);
      },
      onError: (listener) => {
        socket.on("error", listener);
      },
      onConnect: (listener) => {
        socket.once("connect", listener);
      },
      end: (bytes, done) => {
        socket.end(bytes, done);
      },
      destroy: (error) => {
        socket.destroy(error);
      },
    };
  },
  async open(path) {
    const handle = await open(path, constants.O_WRONLY);
    return {
      isCharacterDevice: async () => (await handle.stat()).isCharacterDevice(),
      write: async (bytes) => {
        await handle.write(bytes);
      },
      close: () => handle.close(),
    };
  },
};
