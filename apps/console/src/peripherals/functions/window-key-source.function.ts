/**
 * Purpose: `windowKeySource(target)`, the `WebKeySource` of this tab: every `keydown` the window sees (capture phase,
 *          so a focused field cannot hide it) and `blur` as `leave`.
 * Boundary: observes only: the listener is passive, never prevents a key or stops it, so a focused field still gets
 *           what was typed. Reads the key's value, time stamp and modifier flags; nothing is stored or sent. An event
 *           without a string `key` is ignored.
 * Runtime: browser (node in tests, over an `EventTarget`)
 * Governing contract: ACA-2792 wave h3 (keystroke-timing scanner in the browser; no driver or device access).
 */
import type { WebKeyEvent, WebKeySource } from "../types/web-key-source.type";

/** The keystroke `event` carries, or null when it is not a keyboard event. */
function keyEventOf(event: Event): WebKeyEvent | null {
  if (!("key" in event) || typeof event.key !== "string") return null;
  const modified =
    ("ctrlKey" in event && event.ctrlKey === true) ||
    ("metaKey" in event && event.metaKey === true) ||
    ("altKey" in event && event.altKey === true);
  return {
    type: "key",
    key: event.key,
    at: event.timeStamp,
    repeat: "repeat" in event && event.repeat === true,
    composing: "isComposing" in event && event.isComposing === true,
    modified,
  };
}

/**
 * This tab's keystrokes.
 *
 * @example
 * const stop = windowKeySource(window).start((event) => scanner.accept(event));
 */
export function windowKeySource(target: EventTarget): WebKeySource {
  return {
    start(onEvent) {
      const onKeyDown = (event: Event): void => {
        const key = keyEventOf(event);
        if (key !== null) onEvent(key);
      };
      const onBlur = (): void => onEvent({ type: "leave" });
      target.addEventListener("keydown", onKeyDown, { capture: true, passive: true });
      target.addEventListener("blur", onBlur);
      return () => {
        target.removeEventListener("keydown", onKeyDown, { capture: true });
        target.removeEventListener("blur", onBlur);
      };
    },
  };
}
