// Academorix file contract:
// Purpose: checks what the console sends to the desktop layer's bridges (prefs, badge, menu words and state, typing,
//          notifications, open at login) against the same limits as the Tauri shell's commands.
// Boundary: pure; throws BridgeInputError for anything outside the shape (the call is refused, nothing changes). Labels and
//           notification text are cleaned (control characters dropped, capped) the way native.rs `clean` does.
// Runtime: Electron main process.
// Governing contract: README "The desktop layer"; src-tauri/src/native.rs (`clean`, `id_ok`, limits), prefs.rs.

import { BridgeInputError } from "../bridges/bridge.kind.ts";
import {
  MAX_ACADEMIES,
  MAX_BADGE,
  MAX_BODY,
  MAX_ENABLED,
  MAX_ENTRIES,
  MAX_ID,
  MAX_LABEL,
  MAX_TITLE,
} from "../constants/menu.constant.ts";
import type { MenuAcademy, MenuState, ShellPrefs } from "../types/shell.type.ts";

const isRecord = (value: unknown): value is object => typeof value === "object" && value !== null;

/** Control characters dropped, capped at `max` characters, trimmed (native.rs `clean`). */
export function cleanText(value: string, max: number): string {
  let out = "";
  let count = 0;
  for (const ch of value) {
    if (count >= max) break;
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) continue;
    out += ch;
    count++;
  }
  return out.trim();
}

/** An id the page may name: short, and nothing but letters, digits and `-_:.` (native.rs `id_ok`). */
export const idOk = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= MAX_ID &&
  /^[A-Za-z0-9_:.-]+$/.test(value);

function bool(input: object, field: string, key: string): boolean {
  const value: unknown = Reflect.get(input, field);
  if (typeof value !== "boolean") throw new BridgeInputError(key);
  return value;
}

/** `shell.set_prefs`: `{ tray, badge, sounds? }`; a missing `sounds` keeps what is stored (prefs.rs). */
export function parsePrefsInput(input: unknown): {
  tray: boolean;
  badge: boolean;
  sounds: boolean | null;
} {
  const key = "shell.set_prefs";
  if (!isRecord(input)) throw new BridgeInputError(key);
  const sounds: unknown = Reflect.get(input, "sounds");
  if (sounds !== undefined && sounds !== null && typeof sounds !== "boolean")
    throw new BridgeInputError(key);
  return {
    tray: bool(input, "tray", key),
    badge: bool(input, "badge", key),
    sounds: typeof sounds === "boolean" ? sounds : null,
  };
}

/** The defaults: everything on (prefs.rs `Default`). */
export const DEFAULT_PREFS: ShellPrefs = Object.freeze({ tray: true, badge: true, sounds: true });

/** The stored file: a missing, partial or broken file keeps the defaults for what it lacks (prefs.rs `parse`). */
function parseJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return null;
  }
}

export function parsePrefsFile(text: string | null): ShellPrefs {
  const raw = parseJson(text);
  if (!isRecord(raw) || Array.isArray(raw)) return { ...DEFAULT_PREFS };
  const pick = (field: keyof ShellPrefs): boolean => {
    const value: unknown = Reflect.get(raw, field);
    return typeof value === "boolean" ? value : DEFAULT_PREFS[field];
  };
  return { tray: pick("tray"), badge: pick("badge"), sounds: pick("sounds") };
}

/** `badge.set`: `{ count }`, a whole number; capped (native.rs takes a u32). */
export function parseBadgeInput(input: unknown): number {
  const key = "badge.set";
  if (!isRecord(input)) throw new BridgeInputError(key);
  const count: unknown = Reflect.get(input, "count");
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0)
    throw new BridgeInputError(key);
  return Math.min(count, MAX_BADGE);
}

/**
 * A notification's text, `{ title, body? }`, cleaned and capped; an empty title shows nothing. `notify.show`, and
 * `notify.allow` (the first notification, shown on the press).
 */
export const notifyInput =
  (key: string) =>
  (input: unknown): { title: string; body: string } => {
    if (!isRecord(input)) throw new BridgeInputError(key);
    const title: unknown = Reflect.get(input, "title");
    const body: unknown = Reflect.get(input, "body");
    if (typeof title !== "string" || title.length > MAX_TITLE * 4) throw new BridgeInputError(key);
    if (body !== undefined && (typeof body !== "string" || body.length > MAX_BODY * 4))
      throw new BridgeInputError(key);
    return {
      title: cleanText(title, MAX_TITLE),
      body: typeof body === "string" ? cleanText(body, MAX_BODY) : "",
    };
  };

export const parseNotifyInput = notifyInput("notify.show");

/** `{ <field>: boolean }` for a one-switch key (`shell.set_open_at_login`, `menu.set_typing`). */
export const parseSwitchInput =
  (key: string, field: string) =>
  (input: unknown): boolean => {
    if (!isRecord(input)) throw new BridgeInputError(key);
    return bool(input, field, key);
  };

/** `menu.set_text`: `{ entries: [{ id, label }] }`; odd ids and empty labels are dropped (native.rs). */
export function parseMenuText(input: unknown): Record<string, string> {
  const key = "menu.set_text";
  if (!isRecord(input)) throw new BridgeInputError(key);
  const entries: unknown = Reflect.get(input, "entries");
  if (!Array.isArray(entries) || entries.length > MAX_ENTRIES) throw new BridgeInputError(key);
  const labels: Record<string, string> = {};
  for (const entry of entries) {
    if (!isRecord(entry)) throw new BridgeInputError(key);
    const id: unknown = Reflect.get(entry, "id");
    const label: unknown = Reflect.get(entry, "label");
    if (typeof label !== "string" || label.length > MAX_LABEL * 4) throw new BridgeInputError(key);
    const clean = cleanText(label, MAX_LABEL);
    if (idOk(id) && clean) labels[id] = clean;
  }
  return labels;
}

/**
 * `menu.set_state`: `{ signedIn, enabled, academies, utcOffsetMinutes? }`. Odd ids and empty labels are dropped
 * and the lists capped (native.rs `desktop_set_menu_state`); a wrong shape is refused.
 */
export function parseMenuState(input: unknown): MenuState {
  const key = "menu.set_state";
  if (!isRecord(input)) throw new BridgeInputError(key);
  const signedIn = bool(input, "signedIn", key);
  const enabled: unknown = Reflect.get(input, "enabled");
  const academies: unknown = Reflect.get(input, "academies");
  if (!Array.isArray(enabled) || enabled.length > MAX_ENTRIES) throw new BridgeInputError(key);
  if (!Array.isArray(academies) || academies.length > MAX_ENTRIES) throw new BridgeInputError(key);
  const list: MenuAcademy[] = [];
  for (const raw of academies) {
    if (!isRecord(raw)) throw new BridgeInputError(key);
    const id: unknown = Reflect.get(raw, "id");
    const label: unknown = Reflect.get(raw, "label");
    const current: unknown = Reflect.get(raw, "current");
    if (typeof label !== "string" || label.length > MAX_LABEL * 4 || typeof current !== "boolean")
      throw new BridgeInputError(key);
    const clean = cleanText(label, MAX_LABEL);
    if (idOk(id) && clean && list.length < MAX_ACADEMIES) list.push({ id, label: clean, current });
  }
  return {
    signedIn,
    enabled: enabled.filter(idOk).slice(0, MAX_ENABLED),
    academies: list,
  };
}
