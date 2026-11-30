// Academorix file contract:
// Purpose: the console's half of the Electron launcher (K2, ACA-1201): the menu bar's "today" model from data the console
//          already reads (today's sessions, what waits for the person), and reading main's navigate event.
// Boundary: desktop-only (build/desktop.ts DESKTOP_ONLY_SOURCES); pure. No child's name ever: a session row is its time and
//           team. Main checks the model again (apps/desktop functions/today-model.function.ts) and refuses anything odd.
// Runtime: the console inside the Electron desktop app.
// Governing contract: apps/desktop/README.md ("The launcher"); AGENTS.md PII row "Desktop app on the device".

/** Mirrors apps/desktop MAX_SECTIONS / MAX_ITEMS / MAX_LABEL: a bigger model is refused whole by main. */
export const LAUNCHER_MAX_ITEMS = 8;
export const LAUNCHER_MAX_LABEL = 120;

/** Where a session row and the "waiting for you" row open. */
export const SESSION_PATH = (eventId: string): string =>
  `/schedule/calendar?open=${encodeURIComponent(eventId)}`;
export const SCHEDULE_PATH = "/schedule/calendar";
export const WAITING_PATH = "/";

export interface LauncherItem {
  id: string;
  label: string;
  path: string;
}

export interface LauncherSection {
  heading: string;
  items: LauncherItem[];
  empty: string | null;
}

/** What main accepts on `launcher.set_today` (apps/desktop types/today.type.ts). */
export type LauncherModel =
  | { enabled: false }
  | {
      enabled: true;
      tooltip: string;
      sections: LauncherSection[];
      openLauncher: string;
      openApp: string;
    };

export const LAUNCHER_OFF: LauncherModel = { enabled: false };

/** A session of today as the menu bar needs it: its time and team, nobody's name, no note. */
export interface LauncherSession {
  id: string;
  startsAt: string;
  teamName: string;
  /** Cancelled sessions are left out. */
  cancelled: boolean;
}

export interface LauncherWords {
  tooltip: string;
  openLauncher: string;
  openApp: string;
  sessionsHeading: string;
  noSessions: string;
  /** "16:00 · U12 Falcons" */
  session: (time: string, team: string) => string;
  waitingHeading: string;
  nothingWaiting: string;
  /** "3 things wait for you" */
  waiting: (count: number) => string;
}

export interface LauncherInput {
  /** The `desktop.launcher` flag (per academy; server answer). */
  enabled: boolean;
  /** Today's sessions, or null when this person has no schedule (the section is left out). */
  sessions: readonly LauncherSession[] | null;
  /** What waits for the person (`needsYou`), or null while unknown (the section is left out). */
  waiting: number | null;
  words: LauncherWords;
  /** The person's own clock format. */
  time: (iso: string) => string;
}

/** One line of the native menu: control characters and backslashes out (main refuses them), capped. */
export function menuText(text: string): string {
  let out = "";
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    out += c < 32 || c === 127 || c === 92 ? " " : ch;
  }
  const folded = out.split(/\s+/).join(" ").trim();
  return folded.length > LAUNCHER_MAX_LABEL
    ? `${folded.slice(0, LAUNCHER_MAX_LABEL - 1)}…`
    : folded;
}

/** The model for main: off when the flag is off; otherwise the sessions and waiting sections this person has. */
export function launcherModel(input: LauncherInput): LauncherModel {
  if (!input.enabled) return LAUNCHER_OFF;
  const { words } = input;
  const sections: LauncherSection[] = [];
  if (input.sessions) {
    const items = [...input.sessions]
      .filter((s) => !s.cancelled)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .slice(0, LAUNCHER_MAX_ITEMS)
      .map((s) => ({
        id: s.id,
        label: menuText(words.session(input.time(s.startsAt), s.teamName)),
        path: SESSION_PATH(s.id),
      }));
    sections.push({
      heading: menuText(words.sessionsHeading),
      items,
      empty: menuText(words.noSessions),
    });
  }
  if (input.waiting !== null) {
    const count = Math.max(0, Math.floor(input.waiting));
    sections.push({
      heading: menuText(words.waitingHeading),
      items: count
        ? [{ id: "waiting", label: menuText(words.waiting(count)), path: WAITING_PATH }]
        : [],
      empty: menuText(words.nothingWaiting),
    });
  }
  return {
    enabled: true,
    tooltip: menuText(words.tooltip),
    sections,
    openLauncher: menuText(words.openLauncher),
    openApp: menuText(words.openApp),
  };
}

/** Main's `desktop:navigate` payload (`{ path }`), or null unless it is one of the console's own paths. */
export function navigatePath(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const path: unknown = Reflect.get(payload, "path");
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return null;
  if (path.length > 2048 || menuText(path) !== path) return null;
  return path;
}
