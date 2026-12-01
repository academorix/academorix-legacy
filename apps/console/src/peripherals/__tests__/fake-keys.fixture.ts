/**
 * Purpose: test helpers for the keystroke scanner: `fakeKeys()` (a `WebKeySource` a test types into), `keyDown()` (one
 *          keystroke) and `typeBurst()` (a code typed key by key at a fixed gap, ended by Enter unless told not to).
 * Boundary: test helpers only; no window, no device.
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3 (burst-timing tests).
 */
import type { WebKeyEvent, WebKeySource } from "../types/web-key-source.type";

/** The flags of a keystroke that are not plain typing. */
interface KeyFlags {
  readonly repeat?: boolean;
  readonly composing?: boolean;
  readonly modified?: boolean;
}

/** One keystroke at `at` milliseconds. */
export function keyDown(key: string, at: number, flags: KeyFlags = {}): WebKeyEvent {
  return {
    type: "key",
    key,
    at,
    repeat: flags.repeat ?? false,
    composing: flags.composing ?? false,
    modified: flags.modified ?? false,
  };
}

/** A key stream a test sends keystrokes into. */
export interface FakeKeys {
  readonly source: WebKeySource;
  /** Delivers `event` while the stream is started. */
  send(event: WebKeyEvent): void;
  /** Whether the stream is started. */
  isListening(): boolean;
  /** How often the stream was started. */
  starts(): number;
}

/** A fresh key stream. */
export function fakeKeys(): FakeKeys {
  let onEvent: ((event: WebKeyEvent) => void) | null = null;
  let starts = 0;
  return {
    source: {
      start(listener) {
        starts += 1;
        onEvent = listener;
        return () => {
          onEvent = null;
        };
      },
    },
    send: (event) => onEvent?.(event),
    isListening: () => onEvent !== null,
    starts: () => starts,
  };
}

/**
 * Types `text` one key every `gapMs` from `startAt`, then Enter (unless `enter` is false); answers the time of the
 * Enter, or where it would have been.
 */
export function typeBurst(
  send: (event: WebKeyEvent) => void,
  text: string,
  startAt: number,
  { gapMs = 5, enter = true }: { readonly gapMs?: number; readonly enter?: boolean } = {},
): number {
  let at = startAt;
  for (const character of text) {
    send(keyDown(character, at));
    at += gapMs;
  }
  if (enter) send(keyDown("Enter", at));
  return at;
}
