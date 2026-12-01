// Academorix file contract:
// Purpose: one keystroke as main sees it before the page does (Electron `before-input-event`), and the stream of them
//          the keyboard-wedge scanner listens to.
// Boundary: types only. main.ts fills them from our own windows only; the page never sends a keystroke over the bridge.
// Runtime: Electron main process.
// Governing contract: ACA-2792 (USB keyboard scanner in Electron main; scans reach the focused window only).

/** One keystroke (the fields of Electron's `Input` the scanner reads, and which page it went to). */
export interface KeyInput {
  /** `keyDown` or `keyUp`. */
  readonly type: string;
  /** The key's value (`"4"`, `"A"`, `"Enter"`, `"Shift"`). */
  readonly key: string;
  readonly isAutoRepeat: boolean;
  readonly control: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  /** The page it went to (its webContents id): a burst never mixes two pages. */
  readonly source: number;
}

/** A stream of keystrokes; `start` begins delivering them and answers the function that stops it. */
export interface KeySource {
  start(onKey: (input: KeyInput) => void): () => void;
}

/** The time now, in epoch milliseconds. */
export type Clock = () => number;
