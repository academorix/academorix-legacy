// Academorix file contract:
// Purpose: the venue wall window (ACA-1236, V16): which console host it shows, the wall's address and pinned venue, the
//          display it takes, the links it may follow, where it may rest, the chord that closes it and its window options.
// Boundary: pure; main.ts opens the window and wires its session and guard with these answers. The wall never gets the
//           preload, a bridge, the keychain token or the app://console origin: it is the web wall page in its own
//           session, signed in with the wall's own limited account.
// Runtime: Electron main process.
// Governing contract: README "The venue wall"; apps/academorix/docs/src/internal/runbooks/venue-wall.md; ADR 0251.

import type { BrowserWindowConstructorOptions } from "electron";

import { APP_ORIGIN } from "../constants/origin.constant.ts";
import {
  WALL_CONSOLE_HOSTS,
  WALL_PARTITION,
  WALL_PATH,
  WALL_SIGN_IN_PATHS,
  WALL_VENUE_ID,
  WALL_VENUE_KEY,
} from "../constants/venue-wall.constant.ts";
import type { AppEnv } from "../types/app-env.type.ts";

/** A wall to open: the venue it pins, or null for the venue the page picks. */
export interface WallPin {
  venue: string | null;
}

export interface WallDisplay {
  id: number;
  bounds: { x: number; y: number; width: number; height: number };
}

export interface WallKey {
  type: string;
  key: string;
  shift: boolean;
  control: boolean;
  meta: boolean;
  alt: boolean;
}

export interface WallWindowInput {
  title: string;
  /** The theme's ground before the page paints. */
  backgroundColor: string;
  /** The display the wall fills. */
  bounds: WallDisplay["bounds"];
}

function parse(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/**
 * The console's web origin the wall shows: the build's own console apex when it names one, else the channel's host.
 *
 * @example
 * wallOrigin({ env: "production", consoleApex: null }); // "https://console.academorix.com"
 */
export function wallOrigin(env: Pick<AppEnv, "env" | "consoleApex">): string {
  const host =
    env.consoleApex ??
    (env.env === "production" ? WALL_CONSOLE_HOSTS.production : WALL_CONSOLE_HOSTS.other);
  return `https://${host}`;
}

/** The wall's address on `origin`, pinned to one venue when `venue` is a venue id. */
export function wallUrl(origin: string, venue: string | null): string {
  const pinned = venue !== null && WALL_VENUE_ID.test(venue) ? venue : null;
  return pinned === null
    ? `${origin}${WALL_PATH}`
    : `${origin}${WALL_PATH}?${WALL_VENUE_KEY}=${encodeURIComponent(pinned)}`;
}

/**
 * Whether an in-app path (a classified link's path, maybe with a query) asks for the wall, and which venue it pins.
 * Null for any other path. A pin that is not a venue id is dropped (the page then picks), never passed on.
 *
 * @example
 * wallPinOfPath("/venue/wall?venue=v_1"); // { venue: "v_1" }
 * wallPinOfPath("/venue"); // null
 */
export function wallPinOfPath(path: string): WallPin | null {
  if (!path.startsWith("/")) return null;
  const u = parse(`https://wall.invalid${path}`);
  if (!u || u.host !== "wall.invalid") return null;
  const clean = u.pathname.replace(/\/+$/, "");
  if (clean !== WALL_PATH) return null;
  const venue = u.searchParams.get(WALL_VENUE_KEY);
  return { venue: venue !== null && WALL_VENUE_ID.test(venue) ? venue : null };
}

/**
 * Whether a URL the console's window tried to load is its own `app://console/venue/wall`: the console build has no
 * wall (Venue is another build), so the wall window opens instead of a page that is not found.
 */
export function wallPinOfAppUrl(raw: string): WallPin | null {
  const u = parse(raw);
  if (!u || `${u.protocol}//${u.host}` !== APP_ORIGIN) return null;
  return wallPinOfPath(`${u.pathname}${u.search}`);
}

const sameOrigin = (u: URL, origin: string) =>
  u.protocol === "https:" && `${u.protocol}//${u.host}` === origin;

/**
 * What the wall does with a URL its page tries to load: only the console's own web host loads; everything else (other
 * hosts, mail, files, the app's own origin) is dropped. An unattended screen never opens the system browser.
 */
export function wallNavigation(raw: string, origin: string): "load" | "drop" {
  const u = parse(raw);
  return u && sameOrigin(u, origin) ? "load" : "drop";
}

/**
 * Whether the wall may rest on the page it reached: its own page, or a step of the sign-in on the console's host.
 * Anything else (a link inside the console, the browser's history) sends it back to the wall.
 */
export function wallSettled(raw: string, origin: string): boolean {
  const u = parse(raw);
  if (!u || !sameOrigin(u, origin)) return false;
  const path = u.pathname.replace(/\/+$/, "") || "/";
  if (path === WALL_PATH) return true;
  return WALL_SIGN_IN_PATHS.some((p) =>
    p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`),
  );
}

/**
 * The display the wall fills: the first one that is not the main display (the big screen beside the desk), else the
 * main display.
 */
export function wallDisplay(
  displays: readonly WallDisplay[],
  primaryId: number,
): WallDisplay["bounds"] | null {
  const other = displays.find((d) => d.id !== primaryId);
  const chosen = other ?? displays.find((d) => d.id === primaryId) ?? displays[0];
  return chosen ? { ...chosen.bounds } : null;
}

/**
 * The chord that closes the wall: ⌘⇧W on a Mac, Ctrl+Shift+W elsewhere. Escape does nothing on the wall (runbook), so
 * the screen never leaves by a stray key.
 */
export function isWallExitKey(input: WallKey, platform: string): boolean {
  if (input.type !== "keyDown" || input.alt || !input.shift) return false;
  if (input.key.toLowerCase() !== "w") return false;
  return platform === "darwin" ? input.meta && !input.control : input.control && !input.meta;
}

/**
 * The wall window: kiosk and full screen on its display, every renderer lock of the main window, no preload (so no
 * bridge), its own session partition, no DevTools in any build, and no throttling while another window has the focus
 * (the wall keeps its live counts current).
 */
export function wallWindowOptions(input: WallWindowInput): BrowserWindowConstructorOptions {
  return {
    title: input.title,
    x: input.bounds.x,
    y: input.bounds.y,
    width: input.bounds.width,
    height: input.bounds.height,
    show: false,
    kiosk: true,
    fullscreen: true,
    autoHideMenuBar: true,
    backgroundColor: input.backgroundColor,
    webPreferences: {
      partition: WALL_PARTITION,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      experimentalFeatures: false,
      spellcheck: false,
      navigateOnDragDrop: false,
      safeDialogs: true,
      backgroundThrottling: false,
      devTools: false,
    },
  };
}
