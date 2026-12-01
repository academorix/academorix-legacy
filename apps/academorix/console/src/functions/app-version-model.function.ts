/*
 * "A new version is ready" (ACA-2936), the rules, kept pure so they are unit-tested
 * (`functions/__tests__/app-version-model.test.ts`). `app-version.function.ts` gives them the real page.
 *
 * What is decided here:
 *   - what `version.json` must look like to be believed (anything else is "could not read", never "new");
 *   - when the page asks again (every ten minutes while it is visible, when the tab comes back, never
 *     twice within a minute, never offline, never while a read is in flight);
 *   - that once a newer build has been seen the page stops asking (every later ask answers "new");
 *   - when the prompt may be shown (at most once a day, ui.md "App updates").
 *
 * A page that cannot tell (the file is missing, the host is down, the answer is not the file) says
 * nothing. A wrong "new version" would send people through a reload for no reason.
 */

/** How often a visible page asks which build is live. */
export const CHECK_EVERY_MS = 10 * 60_000;

/** The least time between two asks, however the page was woken (the tab coming back, the network returning). */
export const MIN_GAP_MS = 60_000;

/** The prompt is shown at most once a day (ui.md "App updates"). */
export const PROMPT_EVERY_MS = 24 * 60 * 60_000;

/** The build id inside `version.json`, or null when the text is not that file. */
export function parseVersionFile(text: string): string | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const build = Reflect.get(value, "build");
  return typeof build === "string" && /^[0-9a-zA-Z._-]{4,64}$/.test(build) ? build : null;
}

/** True when the file names a build other than the one this page runs. */
export function isNewerBuild(running: string, served: string | null): boolean {
  return served !== null && served !== running;
}

/** What one ask came to. */
export type VersionCheck =
  /** The live build is the one this page runs. */
  | "same"
  /** A different build is live (also the answer to every later call: the page stops reading the file). */
  | "new"
  /** Not asked: too soon after the last ask, offline, hidden, or a read is already running. */
  | "skipped"
  /** Asked, and could not tell (the file could not be read or is not the file). */
  | "unreadable";

/** The page the watcher acts on; a test passes its own. */
export interface VersionHost {
  /** The text of `/version.json` read fresh from the network; rejects when it cannot be read. */
  readServed(): Promise<string>;
  now(): number;
  /** True while the tab is in front of the person. */
  visible(): boolean;
  /** False only when the browser knows it is offline. */
  online(): boolean;
}

export interface VersionWatcher {
  /** Ask now (a timer, the tab coming back). Resolves with what came of it. */
  check(): Promise<VersionCheck>;
}

/**
 * One watcher for one page load. Once a newer build has been seen it never reads the file again.
 * The first ask counts its gap from the watcher's creation, so a page that has just loaded does not
 * ask for the file it was just served with.
 */
export function createVersionWatcher(host: VersionHost, running: string): VersionWatcher {
  let lastAskAt = host.now();
  let reading = false;
  let found = false;
  return {
    async check() {
      if (found) return "new";
      if (reading || !host.visible() || !host.online()) return "skipped";
      if (host.now() - lastAskAt < MIN_GAP_MS) return "skipped";
      reading = true;
      lastAskAt = host.now();
      try {
        const served = parseVersionFile(await host.readServed());
        if (served === null) return "unreadable";
        if (!isNewerBuild(running, served)) return "same";
        found = true;
        return "new";
      } catch {
        return "unreadable";
      } finally {
        reading = false;
      }
    },
  };
}

/** May the prompt be shown now? `lastShownAt` is when it last was (ms since the epoch), or null. */
export function promptDue(lastShownAt: number | null, now: number): boolean {
  if (lastShownAt === null || !Number.isFinite(lastShownAt)) return true;
  // A clock set back is no reason to stay silent for a year.
  if (lastShownAt > now) return true;
  return now - lastShownAt >= PROMPT_EVERY_MS;
}

/** What holds the prompt back right now. */
export interface PromptSurface {
  /** A drawer, sheet or dialog is open (`modalOverlayOpen`): the person is in the middle of something. */
  modalOpen: boolean;
  /** The check-in station is the page: a family at the screen sees no console words. */
  station: boolean;
}

/** Why the prompt waits (the page asks again soon), or null when it may be shown. */
export function promptHeldBy(surface: PromptSurface): "station" | "modal" | null {
  if (surface.station) return "station";
  return surface.modalOpen ? "modal" : null;
}
