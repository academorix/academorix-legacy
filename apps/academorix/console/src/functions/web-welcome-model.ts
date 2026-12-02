/*
 * The web console's first-open welcome (ACA-2835): the desktop app's brand opening, silent, the
 * first time a member opens the console in a browser. This decides whether it plays. Pure, so
 * `web-welcome-model.test.ts` runs it.
 *
 *   - Once per member: a Seen Record under `WELCOME_STORY_ID` in the user-scope `tours.seen`
 *     setting (spec 053's store: every device, with this device's copy as the fallback).
 *   - A link always wins: opened from an invite, the mobile app's "Open in console", a connector's
 *     return, a sign-in with a destination, or any address but the console's home, the console
 *     goes straight there and the welcome is recorded as skipped without playing.
 *   - Never on a shared or special surface: a check-in station open on this device, the reception
 *     desk, the venue wall, the operator page, a support session (acting as a member), or the
 *     desktop app (which plays its own, with sound, before sign-in). Nothing is recorded then, so
 *     the member still gets it on their own first open.
 *   - At most `WELCOME_CAP_MS`, and it never holds sign-in: the console is already there under it.
 */

/** The welcome's Seen Record id in `tours.seen` (a coded id, never a person's data). */
export const WELCOME_STORY_ID = "console.opening";
/** Bump to show the welcome again to everyone. */
export const WELCOME_VERSION = 1;
/** The longest the welcome is on screen, from the moment it covers the console. */
export const WELCOME_CAP_MS = 3000;
/** The web opening's rest on the mark (the desktop rests 1700 ms before its pages). */
export const WEB_OPENING_HOLD_MS = 400;
/**
 * How long, after the console opens, the member's seen state may take to arrive. Later than this
 * the welcome would cover a console already in use, so it waits for the next page load instead.
 */
export const WELCOME_DECIDE_MS = 1500;

/** How the welcome ended: it played to its end, Skip, any key, any click, or a link skipped it. */
export type WelcomeEnd = "end" | "skip" | "key" | "pointer" | "link";

/** Addresses only a link opens: an invite, a handoff from the mobile app, a connector, the desktop sign-in. */
const LINK_PATHS = /^\/(?:i\/|invite\/|handoff(?:\/|$)|connect\/|desktop\/authorize(?:\/|$))/;
/** The reception desk (and its check-in station), the venue wall, the operator page. */
const SPECIAL_PATHS = /^\/(?:front-desk|venue\/wall|operator)(?:\/|$)/;

/** Was this address opened from a link? `search` is the query string, with or without its "?". */
export function isLinkEntry(path: string, search: string): boolean {
  if (LINK_PATHS.test(path)) return true;
  const q = new URLSearchParams(search);
  const next = q.get("next");
  if (next !== null && next !== "" && next !== "/") return true;
  return q.has("token") || q.has("invite");
}

/** The console's home, with nothing in the query but the sign-up's own `welcome` marker. */
export function atHome(path: string, search: string): boolean {
  if (path !== "/") return false;
  return [...new URLSearchParams(search).keys()].every((k) => k === "welcome");
}

export const specialPath = (path: string): boolean => SPECIAL_PATHS.test(path);

/** The member's Seen Records, as `tours.seen` holds them. */
export type SeenRecords = Readonly<Record<string, { version: number } | undefined>>;

/** The welcome is recorded (played, skipped or passed by a link) at this version or later. */
export const welcomeSeen = (seen: SeenRecords): boolean =>
  (seen[WELCOME_STORY_ID]?.version ?? 0) >= WELCOME_VERSION;

export interface WelcomeInput {
  /** The desktop app's build: it has its own welcome. */
  desktop: boolean;
  /** This tab acts as a member for support (spec 046). */
  supportSession: boolean;
  /** A check-in station is open on this device. */
  stationOnDevice: boolean;
  /** Where the console was first shown in this page load. */
  path: string;
  search: string;
  /** The tab was opened from a link, at this load or before a reload it led to. */
  linkEntry: boolean;
  /** Whether the member has the welcome recorded; null until their settings have answered. */
  seen: boolean | null;
  /** The member's "Play tours automatically" (`tours.autoplay`). */
  autoplay: boolean;
}

/**
 * `play` it now; `mark` it skipped without playing (a link won); `wait` for the member's seen
 * state; `none`: nothing to do on this page load.
 */
export type WelcomeDecision = "play" | "mark" | "wait" | "none";

export function welcomeDecision(i: WelcomeInput): WelcomeDecision {
  if (i.desktop || i.supportSession || i.stationOnDevice || specialPath(i.path)) return "none";
  if (i.seen === null) return "wait";
  if (i.seen) return "none";
  if (i.linkEntry || !atHome(i.path, i.search)) return "mark";
  return i.autoplay ? "play" : "none";
}

/** The Seen Record's outcome for how the welcome ended. */
export const welcomeOutcome = (how: WelcomeEnd): "completed" | "skipped" =>
  how === "end" ? "completed" : "skipped";

/** The analytics event for how it ended (catalogued props only; no person, no address). */
export function welcomeEvent(
  how: WelcomeEnd,
  ms: number,
  reducedMotion: boolean,
):
  | { name: "welcome_seen"; props: { surface: "console"; reduced_motion: boolean; ms: number } }
  | {
      name: "welcome_skipped";
      props: { surface: "console"; method: Exclude<WelcomeEnd, "end">; ms: number };
    } {
  const rounded = Math.max(0, Math.round(ms));
  return how === "end"
    ? {
        name: "welcome_seen",
        props: { surface: "console", reduced_motion: reducedMotion, ms: rounded },
      }
    : { name: "welcome_skipped", props: { surface: "console", method: how, ms: rounded } };
}

// --- the skip hint: a finger taps, a keyboard presses ---------------------------------------------

/** The primary input is a finger: nothing to hover with, a coarse pointer. */
export const TOUCH_QUERY = "(hover: none) and (pointer: coarse)";

/** The opening's skip hint: "Tap to skip" on a touch screen, "Press any key to skip" elsewhere. */
export const openingHintKey = (touch: boolean) =>
  touch ? "console.opening.hintTouch" : "console.opening.hint";

// --- after the welcome: focus lands on the page's main heading ------------------------------------

/** The page behind may still be loading: look again this often, this many times (1.5 s in all). */
export const HEADING_RETRY_MS = 100;
export const HEADING_TRIES = 15;

/** The slice of an element the focus move uses (a test passes a plain object). */
export interface HeadingElement {
  closest(selectors: string): unknown;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
  focus(options?: { preventScroll?: boolean }): void;
}

/** The slice of `document` the focus move uses. */
export interface HeadingHost {
  readonly activeElement: unknown;
  readonly body: unknown;
  querySelectorAll(selectors: "h1"): ArrayLike<HeadingElement>;
}

/** `focused`: the heading has focus; `member`: they already moved on, leave it; `none`: no heading yet. */
export type HeadingFocus = "focused" | "member" | "none";

/** Headings that are not the page's: inside a dialog, hidden, inert. */
const NOT_THE_PAGE =
  '[role="dialog"], [aria-modal="true"], [hidden], [inert], [aria-hidden="true"]';

/**
 * Once the opening has closed, focus the page's main heading (the first `h1` that belongs to the
 * page, made focusable with `tabindex="-1"` when it is not already), so a screen reader announces
 * where the member landed. Focus that is already on a control (the member clicked or tabbed
 * meanwhile) is never taken.
 */
export function focusMainHeading(host: HeadingHost): HeadingFocus {
  if (host.activeElement !== null && host.activeElement !== host.body) return "member";
  for (const heading of Array.from(host.querySelectorAll("h1"))) {
    if (heading.closest(NOT_THE_PAGE) !== null) continue;
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
    return "focused";
  }
  return "none";
}

// --- the link marker: an invite's acceptance reloads the console at its home --------------------

const LINK_KEY = "academorix.welcome.link";

/** The slice of `sessionStorage` the marker uses (a test passes a Map-backed one). */
export interface MarkerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Whether this tab was opened from a link: this address is one, or an earlier one in this tab was
 * and the decision has not been made yet (an invite reloads the console at its home once it is
 * accepted). Holds a flag only, never the address. Storage blocked: this address alone decides.
 */
export function noteLinkEntry(
  storage: MarkerStorage | null,
  path: string,
  search: string,
): boolean {
  const link = isLinkEntry(path, search);
  try {
    if (link) storage?.setItem(LINK_KEY, "1");
    return link || storage?.getItem(LINK_KEY) === "1";
  } catch {
    return link;
  }
}

/** The decision is made: forget the marker. */
export function clearLinkEntry(storage: MarkerStorage | null): void {
  try {
    storage?.removeItem(LINK_KEY);
  } catch {
    /* storage blocked: nothing was kept */
  }
}
