// Academorix file contract:
// Purpose: `createKeyRelay`, the keystroke stream the scanner listens to: main pushes each keystroke of our own windows,
//          and the relay hands it on only while the scanner listens.
// Boundary: in memory; it keeps no keystroke (each is handed on or dropped at once). One listener at a time: a second
//           `start` replaces the first, and a stale stop never stops the newer one.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (scanner in Electron main; nothing typed is logged or stored).

import type { KeyInput, KeySource } from "../types/key-input.type.ts";

/** The relay: the scanner's source, and where main pushes keystrokes. */
export interface KeyRelay {
  readonly source: KeySource;
  push(input: KeyInput): void;
}

/**
 * A relay with no listener.
 *
 * @example
 * const relay = createKeyRelay();
 * contents.on("before-input-event", (_e, input) => relay.push({ ...input, source: contents.id }));
 */
export function createKeyRelay(): KeyRelay {
  let sink: ((input: KeyInput) => void) | null = null;
  return {
    source: {
      start(onKey) {
        sink = onKey;
        return () => {
          if (sink === onKey) sink = null;
        };
      },
    },
    push(input) {
      sink?.(input);
    },
  };
}
