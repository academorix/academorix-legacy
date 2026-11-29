/*
 * Layout mode (console revamp R1-24; owner decisions 22 and 29, 13 Nov): each person can arrange the
 * rail, the top bar and the settings list, and owners and admins set a default per console role.
 * Two settings keys hold it: `appearance.layout` (the person's own, user scope) and
 * `appearance.layout.roleDefaults` (the academy's defaults per role, tenant scope). Every entry is an
 * id from the console's own models (nav sections and items, top bar places, settings pages), never a
 * free address or free text; the console drops an id it no longer knows.
 *
 * Owner rules (decision 29) the console applies when it arranges: a page moves only inside its own
 * section; the top bar has at most six places; Home, Activity, and Data and privacy cannot be hidden.
 * The last two are checked here too, so a saved value can never hide them.
 */

export interface ConsoleLayoutValue {
  v: 1;
  /** Rail sections in the person's order (section ids). */
  sections: string[];
  /** Per section, its pages in the person's order (nav item ids). */
  pages: Record<string, string[]>;
  /** Nav items the person hid from the rail. */
  hidden: string[];
  /** The top bar's places, in order (at most `CONSOLE_TOPBAR_MAX`). */
  topbar: string[];
  /** Settings pages in the person's order (settings page ids). */
  settings: string[];
}

export interface ConsoleLayoutRoleDefaults {
  v: 1;
  /** Per console role (`owner`, `admin`, `coach`, …), that role's starting layout. */
  roles: Record<string, ConsoleLayoutValue>;
}

export const CONSOLE_TOPBAR_MAX = 6;

/**
 * Rail pages a person can never hide (decision 29). Only real rail page ids belong here (a console
 * test checks each against NAV_SECTIONS; lead follow-up on nr-23): Home is the page `overview`.
 * Activity is a side panel (the shell's panel slot) and Data and privacy lives in the settings
 * window: neither is a rail page, so a layout cannot hide them and they need no entry.
 */
export const CONSOLE_LAYOUT_UNHIDEABLE: readonly string[] = ["overview"];

const LIST_MAX = 200;

/** The most a stored layout value may take, as JSON (a role-defaults value: all its roles). */
export const CONSOLE_LAYOUT_MAX_BYTES = 32_768;

const tooBig = (value: unknown): boolean =>
  new TextEncoder().encode(JSON.stringify(value)).length > CONSOLE_LAYOUT_MAX_BYTES;

export const EMPTY_CONSOLE_LAYOUT: ConsoleLayoutValue = {
  v: 1,
  sections: [],
  pages: {},
  hidden: [],
  topbar: [],
  settings: [],
};

export const EMPTY_CONSOLE_LAYOUT_ROLE_DEFAULTS: ConsoleLayoutRoleDefaults = { v: 1, roles: {} };

const ID = /^[a-z0-9][a-z0-9._:-]{0,79}$/;

/** A list of distinct ids, at most `max` long; null when good, else what is wrong. */
function idList(value: unknown, max: number): string | null {
  if (!Array.isArray(value)) return "must be a list";
  if (value.length > max) return "has too many entries";
  const seen = new Set<string>();
  for (const id of value) {
    if (typeof id !== "string" || !ID.test(id)) return "has an invalid id";
    if (seen.has(id)) return "has a repeated id";
    seen.add(id);
  }
  return null;
}

/** Shape check for `appearance.layout` (the server validator and the console share it). */
export function validateConsoleLayout(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return "must be an object";
  if (tooBig(value)) return "is too large";
  const v = value as Partial<Record<keyof ConsoleLayoutValue, unknown>>;
  if (v.v !== 1) return "must have v: 1";
  for (const key of ["sections", "hidden", "settings"] as const) {
    const bad = idList(v[key], LIST_MAX);
    if (bad) return `${key} ${bad}`;
  }
  const bad = idList(v.topbar, CONSOLE_TOPBAR_MAX);
  if (bad) return `topbar ${bad}`;
  if (typeof v.pages !== "object" || v.pages === null || Array.isArray(v.pages))
    return "pages must be an object";
  const pages = v.pages as Record<string, unknown>;
  if (Object.keys(pages).length > LIST_MAX) return "pages has too many sections";
  for (const [section, list] of Object.entries(pages)) {
    if (!ID.test(section)) return "pages has an invalid section id";
    const badPages = idList(list, LIST_MAX);
    if (badPages) return `pages ${badPages}`;
  }
  const hidden = v.hidden as string[];
  if (hidden.some((id) => CONSOLE_LAYOUT_UNHIDEABLE.includes(id)))
    return "hides a page that is always shown";
  return null;
}

/** Shape check for `appearance.layout.roleDefaults`. */
export function validateConsoleLayoutRoleDefaults(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return "must be an object";
  if (tooBig(value)) return "is too large";
  const v = value as { v?: unknown; roles?: unknown };
  if (v.v !== 1) return "must have v: 1";
  if (typeof v.roles !== "object" || v.roles === null || Array.isArray(v.roles))
    return "must have a roles object";
  const roles = v.roles as Record<string, unknown>;
  if (Object.keys(roles).length > 40) return "has too many roles";
  for (const [role, layout] of Object.entries(roles)) {
    if (!ID.test(role)) return "has an invalid role";
    const bad = validateConsoleLayout(layout);
    if (bad) return `${role}: ${bad}`;
  }
  return null;
}
