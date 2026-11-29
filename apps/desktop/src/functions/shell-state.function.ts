// Academorix file contract:
// Purpose: the small files the desktop layer keeps in the app's data folder: the first-run welcome's "seen" marker and the
//          shell preferences (tray, badge, sounds), with the same names, defaults and rules as the Tauri shell, and the
//          notifications' "asked" marker (Electron has no permission call: pressing "Turn on notifications" is the ask).
// Boundary: over an injected file port (main passes node:fs under app.getPath("userData")); never web storage. No file
//           holds personal data: two empty markers and three switches.
// Runtime: Electron main process.
// Governing contract: README "The desktop layer"; src-tauri/src/welcome.rs (marker `welcomed`), prefs.rs (`shell-prefs.json`);
//                     AGENTS.md PII row "Desktop app on the device".

import type { ShellPrefs } from "../types/shell.type.ts";
import { parsePrefsFile } from "./shell-input.function.ts";

/** The marker's file name in the data folder (welcome.rs `MARKER`). */
export const WELCOME_MARKER = "welcomed";
/** The preferences' file name in the data folder (prefs.rs `FILE`). */
export const PREFS_FILE = "shell-prefs.json";
/** The notifications' marker: the person pressed "Turn on notifications" on this computer. */
export const NOTIFY_MARKER = "notify-asked";

/** One file in the app's data folder; every call may throw (the folder can't be resolved or written). */
export interface DataFilePort {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
}

export interface WelcomeMarker {
  /**
   * Whether the welcome is due. Not when the marker is there, when the run is told to skip it, or when the app was opened
   * from a link (a link always wins: it is recorded as seen). A folder that can't be read counts as seen, so nobody is held
   * behind a welcome that can't be dismissed (welcome.rs `begin`).
   */
  status(opts: { openedByLink: boolean }): Promise<{ pending: boolean }>;
  /** The welcome was finished or skipped: record it (welcome.rs `desktop_welcome_done`). */
  finish(): Promise<void>;
  /** Non-production builds only: forget it was seen, so it shows again; false when this build may not. */
  forget(): Promise<boolean>;
}

export function welcomeMarker(
  files: DataFilePort,
  opts: { testing: boolean; skip: boolean; warn(message: string): void },
): WelcomeMarker {
  const seen = async (): Promise<boolean> => {
    try {
      return (await files.read(WELCOME_MARKER)) !== null;
    } catch {
      return true;
    }
  };
  const finish = async (): Promise<void> => {
    if (await seen()) return;
    try {
      await files.write(WELCOME_MARKER, "");
    } catch {
      opts.warn("could not record that the welcome was seen");
    }
  };
  return {
    async status({ openedByLink }) {
      if (opts.skip || (await seen())) return { pending: false };
      if (openedByLink) {
        await finish();
        return { pending: false };
      }
      return { pending: true };
    },
    finish,
    async forget() {
      if (!opts.testing) return false;
      try {
        await files.remove(WELCOME_MARKER);
      } catch {
        // Nothing there to forget.
      }
      return true;
    },
  };
}

export interface PrefsStore {
  get(): Promise<ShellPrefs>;
  /** Saved and returned; a missing `sounds` keeps the stored one (prefs.rs `desktop_set_shell_prefs`). */
  set(change: { tray: boolean; badge: boolean; sounds: boolean | null }): Promise<ShellPrefs>;
}

export function prefsStore(files: DataFilePort, warn: (message: string) => void): PrefsStore {
  let cached: ShellPrefs | null = null;
  const get = async (): Promise<ShellPrefs> => {
    if (cached) return cached;
    let text: string | null = null;
    try {
      text = await files.read(PREFS_FILE);
    } catch {
      text = null;
    }
    cached = parsePrefsFile(text);
    return cached;
  };
  return {
    get,
    async set(change) {
      const current = await get();
      const next: ShellPrefs = {
        tray: change.tray,
        badge: change.badge,
        sounds: change.sounds ?? current.sounds,
      };
      cached = next;
      try {
        await files.write(PREFS_FILE, JSON.stringify(next));
      } catch {
        warn("could not save the shell preferences");
      }
      return next;
    },
  };
}

export interface NotifyMarker {
  /**
   * Whether the person pressed "Turn on notifications" on this computer. Until then nothing is shown, so the OS never puts
   * up its own prompt at a moment nobody chose (native.rs `desktop_notify` shows only once granted). A folder that can't
   * be read counts as not asked.
   */
  asked(): Promise<boolean>;
  /** The press: recorded on disk, and for this run even when the folder can't be written. */
  record(): Promise<void>;
}

export function notifyMarker(files: DataFilePort, warn: (message: string) => void): NotifyMarker {
  let known = false;
  return {
    async asked() {
      if (known) return true;
      try {
        known = (await files.read(NOTIFY_MARKER)) !== null;
      } catch {
        known = false;
      }
      return known;
    },
    async record() {
      known = true;
      try {
        await files.write(NOTIFY_MARKER, "");
      } catch {
        warn("could not record that notifications were turned on");
      }
    },
  };
}
