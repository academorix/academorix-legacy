import { useSyncExternalStore } from "react";

/*
 * What the desktop app tells the person while the window is out of sight (backlog 3D.6): the
 * dock badge counts approvals waiting for them, and a native notification says that something
 * new arrived — an approval, a check-in, a message. Only counts and kinds ever leave the page
 * (never a child's, sender's or approver's name): an OS notification stays in the notification
 * centre and shows on a locked screen of a shared front-desk machine.
 *
 * Pure parts live here so `scripts/desktop-signals.test.mjs` can run them; the component that
 * reads the live queries is `components/dashboard/desktop-signals.tsx`.
 */

export type SignalKind = "approvals" | "checkins" | "messages";
export const SIGNAL_KINDS: readonly SignalKind[] = ["approvals", "checkins", "messages"];

/**
 * Remembers the last count per kind and answers how many are new. The first reading seeds the
 * count (opening the app is not "something arrived"); a drop (decided, read, picked up) lowers
 * it without a notification; `reset` forgets everything (another academy, another person).
 */
export function createSignalTracker() {
  const last = new Map<string, number>();
  return {
    /** How many arrived since the previous reading of `key` (0 on the first). */
    newSince(key: string, count: number): number {
      const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
      const prev = last.get(key);
      last.set(key, n);
      return prev === undefined ? 0 : Math.max(0, n - prev);
    },
    reset() {
      last.clear();
    },
  };
}

/** Arrivals so far today: everyone who is here or already picked up. */
export const arrivedCount = (totals: { here: number; pickedUp: number }): number =>
  totals.here + totals.pickedUp;

// --- per-device choices -------------------------------------------------------------------------

export type DesktopNotifyPrefs = Readonly<Record<SignalKind, boolean>>;
export const DEFAULT_NOTIFY_PREFS: DesktopNotifyPrefs = {
  approvals: true,
  checkins: true,
  messages: true,
};
export const NOTIFY_PREFS_KEY = "academorix.console.desktop-notifications";

/** Keep only known kinds with boolean values; anything else is the default (on). */
export function sanitizeNotifyPrefs(raw: unknown): DesktopNotifyPrefs {
  const out: Record<SignalKind, boolean> = { ...DEFAULT_NOTIFY_PREFS };
  if (typeof raw !== "object" || raw === null) return out;
  const r = raw as Record<string, unknown>;
  for (const k of SIGNAL_KINDS) if (typeof r[k] === "boolean") out[k] = r[k];
  return out;
}

const listeners = new Set<() => void>();
let cache: { raw: string | null; value: DesktopNotifyPrefs } | null = null;

function read(): DesktopNotifyPrefs {
  let raw: string | null = null;
  try {
    raw = globalThis.localStorage?.getItem(NOTIFY_PREFS_KEY) ?? null;
  } catch {
    /* storage blocked: the defaults apply */
  }
  if (cache && cache.raw === raw) return cache.value;
  let parsed: unknown = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  cache = { raw, value: sanitizeNotifyPrefs(parsed) };
  return cache.value;
}

/** The device's notification choices (not synced: they belong to this machine). */
export const getNotifyPrefs = read;

export function setNotifyPref(kind: SignalKind, on: boolean): void {
  const next = { ...read(), [kind]: on };
  try {
    globalThis.localStorage?.setItem(NOTIFY_PREFS_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: the choice lasts until reload */
    cache = { raw: null, value: next };
  }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useDesktopNotifyPrefs(): DesktopNotifyPrefs {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_NOTIFY_PREFS);
}
