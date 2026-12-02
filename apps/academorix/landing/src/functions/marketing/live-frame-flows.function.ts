/**
 * Which live frames of the website are more than one screen, and which of them play on their own
 * (owner row "frames that work", 19 Nov 2026). Read by `src/components/land/kit/live-frame-client.ts`.
 *
 * A phone frame whose shot is one of a numbered series (`<area>/<name>-1`, `-2`, `-3` ... captured
 * from the design canvas) is that phone's screens, in order: nothing needs writing here for it. This
 * registry is only for what a series cannot say: a flow of differently named shots (`screens`: the
 * screens AFTER the one the page shows), a console frame that is a flow, and a frame that plays on
 * its own (`autoplay`: the reels rule of ui.md; it stops when the visitor touches it, resumes after
 * 8 s untouched, never plays under reduced motion). Keys are the shot's "<area>/<name>" as the page
 * shows it (`data-shot` on the frame box, written by `LiveShot`).
 */
import type { LiveShotData } from "@/src/constants/marketing/live-shots";

export interface FrameFlow {
  /** The screens that follow the one the page shows, as "<area>/<name>". */
  screens?: readonly string[];
  /** Move on by itself every few seconds while the frame is on the stage. */
  autoplay?: boolean;
}

export const LIVE_FRAME_FLOWS: Readonly<Record<string, FrameFlow>> = {};

export interface FrameScreens {
  /** Every screen of the frame in order, as "<area>/<name>". */
  screens: string[];
  /** Which of them the page shows first. */
  index: number;
  autoplay: boolean;
}

/** The series prefix of a shot name: "modules/staff-photos-2" -> "modules/staff-photos". */
function seriesBase(name: string): string | null {
  const m = /^(.+)-(\d+)$/.exec(name);
  return m ? (m[1] ?? null) : null;
}

/**
 * The screens of a frame, or null when it is a single screen. `phone` says the frame is a phone
 * (its markup holds the phone's screen): only a phone's numbered series is a flow by itself.
 */
export function frameScreens(
  name: string,
  has: (key: string) => boolean,
  phone: boolean,
  registry: Readonly<Record<string, FrameFlow>> = LIVE_FRAME_FLOWS,
): FrameScreens | null {
  const entry = registry[name];
  if (entry?.screens?.length) {
    const screens = [name, ...entry.screens.filter((s) => s !== name && has(s))];
    return screens.length > 1 ? { screens, index: 0, autoplay: entry.autoplay === true } : null;
  }
  const base = seriesBase(name);
  if (!base || !phone) return null;
  const screens: string[] = [];
  for (let k = 1; k <= 12 && has(`${base}-${k}`); k++) screens.push(`${base}-${k}`);
  const index = screens.indexOf(name);
  if (screens.length < 2 || index < 0) return null;
  return { screens, index, autoplay: registry[`${base}-1`]?.autoplay === true };
}

/**
 * The screen's own classes after a swap: the page's mode word (`light` / `dark`) and `axl` stay, the
 * board's scope class (`lvs<n>`, which `scripts/land-live.mjs` writes as `rootClass`) changes.
 */
export function swapRootClass(current: string, to: Pick<LiveShotData, "rootClass">): string {
  const keep = current.split(/\s+/).filter((c) => c && !/^lvs\d+$/.test(c));
  const add = to.rootClass?.split(/\s+/).filter(Boolean) ?? [];
  return [...new Set([...keep, ...add])].join(" ");
}
