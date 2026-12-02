/**
 * Purpose: what the browser's keystroke scanner reads: one keystroke of this tab (or the tab losing the keyboard), and
 *          the stream of them.
 * Boundary: types only. `at` is the event's own time stamp (milliseconds on the page's clock), so a slow handler never
 *           stretches the gap between two keys. Only the fields the scanner needs: no key code, no target element.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3 (keystroke-timing scanner in the browser).
 */

/** A keystroke of this tab, or `leave` when the tab loses the keyboard (a half-typed burst is then forgotten). */
export type WebKeyEvent =
  | {
      readonly type: "key";
      /** The key's value (`"4"`, `"A"`, `"Enter"`, `"Shift"`). */
      readonly key: string;
      /** When it was pressed, in milliseconds on the page's clock. */
      readonly at: number;
      /** A held key repeating. */
      readonly repeat: boolean;
      /** Typed through an input method (IME) composition. */
      readonly composing: boolean;
      /** Control, Meta or Alt was held: a shortcut, never part of a scan. */
      readonly modified: boolean;
    }
  | { readonly type: "leave" };

/** A stream of this tab's keystrokes; `start` begins delivering them and answers the function that stops it. */
export interface WebKeySource {
  start(onEvent: (event: WebKeyEvent) => void): () => void;
}
