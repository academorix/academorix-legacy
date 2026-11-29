// Academorix file contract:
// Purpose: the two ways main reaches a printer, as ports: a TCP connection (a network printer on a raw port) and a
//          device opened for writing (a USB or serial printer under /dev, a Windows printer share).
// Boundary: types only. `functions/node-printer-io.function.ts` is the real one (node:net, node:fs); tests pass fakes.
//           No native add-on: no serialport, node-hid or usb.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (drivers in Electron main, node:net and node:fs only); Stackra ADR 0253 decision 3.

/** One TCP connection to a network printer. */
export interface PrinterSocket {
  /** Calls `onTimeout` when the connection is idle for `ms`. */
  setTimeout(ms: number, onTimeout: () => void): void;
  /** Every error of the connection (a refusal, a reset, a timeout's destroy). */
  onError(listener: (error: unknown) => void): void;
  /** The connection is open. */
  onConnect(listener: () => void): void;
  /** Sends `bytes`, closes the sending side and calls `done` once they are flushed. */
  end(bytes: Uint8Array, done: () => void): void;
  /** Closes the connection with `error`. */
  destroy(error: Error): void;
}

/** A printer device opened for writing. */
export interface PrinterFile {
  /** Whether it is a character device (a printer or serial port under /dev is; a plain file is not). */
  isCharacterDevice(): Promise<boolean>;
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

/** How main reaches printers. */
export interface PrinterIo {
  /** Opens a TCP connection; errors arrive on `onError`. */
  connect(host: string, port: number): PrinterSocket;
  /** Opens an existing device for writing, never creating it; rejects with the Node error (`ENOENT`, `EACCES`). */
  open(path: string): Promise<PrinterFile>;
}
