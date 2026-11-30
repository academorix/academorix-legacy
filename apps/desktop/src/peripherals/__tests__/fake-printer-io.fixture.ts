// Academorix file contract:
// Purpose: a fake `PrinterIo` for the desk hardware tests: records every connection, every byte sent and every device
//          write, and answers like a printer that takes the job, refuses the connection, never answers or is a file.
// Boundary: tests only; touches no network and no file.
// Runtime: node --test.
// Governing contract: ACA-2792 (driver tests with fake sockets and files).

import type { PrinterIo, PrinterSocket } from "../types/printer-io.type.ts";

export interface FakePrinterOptions {
  /** The connection fails with this Node error code (`ECONNREFUSED`, `EACCES`). */
  readonly connectError?: string;
  /** The printer never answers: the connection's timeout fires. */
  readonly silent?: boolean;
  /** Opening a device fails with this Node error code (`ENOENT`, `EACCES`). */
  readonly openError?: string;
  /** Whether an opened path is a character device (default true). */
  readonly characterDevice?: boolean;
}

export interface FakePrinter {
  readonly io: PrinterIo;
  /** Every connection asked for, in order. */
  readonly connects: { host: string; port: number }[];
  /** Every TCP job, as plain byte arrays. */
  readonly sent: { host: string; port: number; bytes: number[] }[];
  /** Every device write, as plain byte arrays. */
  readonly written: { path: string; bytes: number[] }[];
  /** Every device opened, and whether it was closed again. */
  readonly opened: { path: string; closed: boolean }[];
}

const coded = (code: string) => Object.assign(new Error(`fake ${code}`), { code });

export function fakePrinter(options: FakePrinterOptions = {}): FakePrinter {
  const connects: FakePrinter["connects"] = [];
  const sent: FakePrinter["sent"] = [];
  const written: FakePrinter["written"] = [];
  const opened: FakePrinter["opened"] = [];
  const io: PrinterIo = {
    connect(host, port) {
      connects.push({ host, port });
      let onError: ((error: unknown) => void) | null = null;
      let onConnect: (() => void) | null = null;
      let onTimeout: (() => void) | null = null;
      const socket: PrinterSocket = {
        setTimeout: (_ms, listener) => {
          onTimeout = listener;
        },
        onError: (listener) => {
          onError = listener;
        },
        onConnect: (listener) => {
          onConnect = listener;
        },
        end: (bytes, done) => {
          sent.push({ host, port, bytes: [...bytes] });
          done();
        },
        destroy: (error) => {
          onError?.(error);
        },
      };
      queueMicrotask(() => {
        if (options.connectError !== undefined) onError?.(coded(options.connectError));
        else if (options.silent === true) onTimeout?.();
        else onConnect?.();
      });
      return socket;
    },
    async open(path) {
      if (options.openError !== undefined) throw coded(options.openError);
      const entry = { path, closed: false };
      opened.push(entry);
      return {
        isCharacterDevice: async () => options.characterDevice ?? true,
        write: async (bytes) => {
          written.push({ path, bytes: [...bytes] });
        },
        close: async () => {
          entry.closed = true;
        },
      };
    },
  };
  return { io, connects, sent, written, opened };
}
