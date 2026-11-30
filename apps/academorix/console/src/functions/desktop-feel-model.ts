/*
 * The rules behind the desktop app's "feels like an app" behaviour (`desktop-feel.ts`), kept
 * pure so they are unit-tested (`scripts/__tests__/desktop-feel.test.mjs`).
 */

/** What the rules need to know about the element under the pointer. */
export interface FeelTarget {
  tagName: string;
  /** `<input type>`; undefined for anything else. */
  type?: string;
  isContentEditable?: boolean;
  /** Inside something the page made draggable on purpose (`draggable="true"`). */
  draggable?: boolean;
}

const TEXT_INPUTS = new Set([
  "",
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
]);

/** A field the person types in. */
export function isEditable(el: FeelTarget): boolean {
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA") return true;
  return tag === "INPUT" && TEXT_INPUTS.has((el.type ?? "").toLowerCase());
}

/**
 * The system's own menu (Cut / Copy / Paste / Select All) belongs on a field and on selected
 * text. Everywhere else (navigation, buttons, tabs, empty space) a right-click shows nothing,
 * unless the page opens its own context menu there.
 */
export const allowsSystemMenu = (el: FeelTarget, hasSelection: boolean): boolean =>
  isEditable(el) || hasSelection;

/** Images and links are not dragged out of the window like in a browser; real drag handles are. */
export function blocksDrag(el: FeelTarget): boolean {
  if (el.draggable) return false;
  const tag = el.tagName.toUpperCase();
  return tag === "IMG" || tag === "A" || tag === "SVG";
}

/** Pinch-zoom arrives as a wheel event with Ctrl held; the View menu's zoom stays. */
export const isPinchZoom = (e: { ctrlKey: boolean; metaKey?: boolean }): boolean =>
  e.ctrlKey && !e.metaKey;

/**
 * The mouse's side buttons (3 = back, 4 = forward) step through history inside the app, as they
 * do in a browser. The top bar's Back and Forward (and ⌘[ / ⌘]) are the only visible controls:
 * the window's title bar adds none of its own.
 */
export const mouseHistoryDirection = (button: number): "back" | "forward" | null =>
  button === 3 ? "back" : button === 4 ? "forward" : null;
