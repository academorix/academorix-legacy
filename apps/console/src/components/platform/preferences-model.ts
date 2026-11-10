import type { EffectiveSettingEntry, SettingKey } from "@academorix/api";

/*
 * The preference model (spec 051, design.md D4): pure, so `scripts/*.test.mjs` can run it.
 * The provider and the server sync live in `preferences.tsx`.
 */

export type Density = "comfortable" | "compact" | "dense";
export type SidebarMode = "auto" | "expanded" | "collapsed";
export type DateFormat = "locale" | "dmy" | "mdy" | "ymd";
export type TimeFormat = "locale" | "h12" | "h24";

export interface Preferences {
  density: Density;
  sidebar: SidebarMode;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  /** "academy" or an IANA zone. */
  timezone: string;
}

export const DEFAULT_PREFERENCES: Preferences = {
  density: "comfortable",
  sidebar: "auto",
  dateFormat: "locale",
  timeFormat: "locale",
  timezone: "academy",
};

/** Preference field → its settings key. */
export const PREFERENCE_KEYS = {
  density: "appearance.density",
  sidebar: "appearance.sidebar",
  dateFormat: "locale.dateFormat",
  timeFormat: "locale.timeFormat",
  timezone: "locale.timezone",
} as const satisfies Record<keyof Preferences, SettingKey>;

const ALLOWED: { [K in keyof Preferences]?: readonly string[] } = {
  density: ["comfortable", "compact", "dense"],
  sidebar: ["auto", "expanded", "collapsed"],
  dateFormat: ["locale", "dmy", "mdy", "ymd"],
  timeFormat: ["locale", "h12", "h24"],
};

export const PREFS_STORAGE_KEY = "academorix.console.prefs";

/** Keep only known fields with allowed values; anything else falls back to the default. */
export function sanitizePreferences(raw: unknown): Preferences {
  const out: Preferences = { ...DEFAULT_PREFERENCES };
  if (typeof raw !== "object" || raw === null) return out;
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[]) {
    const v = r[k];
    if (typeof v !== "string" || !v) continue;
    const allowed = ALLOWED[k];
    if (allowed && !allowed.includes(v)) continue;
    (out as unknown as Record<string, string>)[k] = v;
  }
  return out;
}

/** Below this width "Automatic" keeps the sidebar on its icon rail (px). */
export const SIDEBAR_AUTO_BREAKPOINT = 1280;

/** Whether the sidebar shows expanded: `auto` folds it to the icon rail below 1280px. */
export function resolveSidebarOpen(mode: SidebarMode, isWide: boolean): boolean {
  return mode === "expanded" || (mode === "auto" && isWide);
}

/**
 * "Automatic" (UX backlog A7 / C2), defined once: the full sidebar at 1280px and wider, the icon
 * rail below it, and while the rail is showing, hovering or focusing it expands the sidebar
 * (`peek`) until the pointer and focus leave. Expanded / Icons only never react to `peek`.
 */
export function resolveSidebarShown(mode: SidebarMode, isWide: boolean, peek: boolean): boolean {
  return resolveSidebarOpen(mode, isWide) || (mode === "auto" && peek);
}

/** The server's user-scope entries → a partial preference set (unknown values dropped). */
export function fromEntries(entries: readonly Pick<EffectiveSettingEntry, "key" | "value">[]) {
  const raw: Record<string, unknown> = {};
  for (const [field, key] of Object.entries(PREFERENCE_KEYS)) {
    const e = entries.find((x) => x.key === key);
    if (e && typeof e.value === "string") raw[field] = e.value;
  }
  return sanitizePreferences(raw);
}
