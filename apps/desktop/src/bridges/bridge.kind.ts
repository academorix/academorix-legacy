// Academorix file contract:
// Purpose: the local Bridge kind: one typed main-process command per key, with the windows allowed to call it.
// Boundary: declarations only; scripts/gen-bridge.mjs reads every defineBridge / defineEvent literal and writes the
//           preload, the allow-list, the dispatch and the console's typed client. Swaps for Stackra's gen (STA-339).
// Runtime: Electron main process.
// Governing contract: Stackra ADR 0251 as amended by 0294 (field names kept), ADR 0052 (local copy); README "The bridge".

import type { WindowLabel } from "../constants/windows.constant.ts";

/** Who called: always one of our windows (check-sender admitted it). */
export interface BridgeContext {
  readonly window: WindowLabel;
}

export interface BridgeSpec<I, O> {
  /** Dotted and stable: `auth.get_token`. A string literal: the generator reads it. */
  readonly key: string;
  /** The windows that may call it: a literal list, read by the generator. */
  readonly windows: readonly WindowLabel[];
  /** Checks what the page sent; throws BridgeInputError. */
  parse(input: unknown): I;
  handle(input: I, ctx: BridgeContext): Promise<O> | O;
}

/** A bridge as main dispatches it: its input type is checked inside `run`. */
export interface RegisteredBridge {
  readonly key: string;
  readonly windows: readonly WindowLabel[];
  run(input: unknown, ctx: BridgeContext): Promise<unknown>;
}

/** The page sent something a bridge does not take; the call is refused and nothing changes. */
export class BridgeInputError extends Error {
  readonly key: string;
  constructor(key: string) {
    super(`bridge ${key}: input refused`);
    this.name = "BridgeInputError";
    this.key = key;
  }
}

export function defineBridge<I, O>(spec: BridgeSpec<I, O>): RegisteredBridge {
  return Object.freeze({
    key: spec.key,
    windows: Object.freeze([...spec.windows]),
    run: async (input: unknown, ctx: BridgeContext) => spec.handle(spec.parse(input), ctx),
  });
}

/** An event main sends to a window by name (webContents.send to that window only). */
export interface EventSpec {
  readonly name: string;
  readonly windows: readonly WindowLabel[];
}

export const defineEvent = (spec: EventSpec): EventSpec =>
  Object.freeze({ name: spec.name, windows: Object.freeze([...spec.windows]) });

/** A parser for a bridge that takes nothing. */
export const noInput =
  (key: string) =>
  (input: unknown): null => {
    if (input !== undefined && input !== null) throw new BridgeInputError(key);
    return null;
  };
