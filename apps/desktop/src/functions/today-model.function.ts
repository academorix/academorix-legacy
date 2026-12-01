// Academorix file contract:
// Purpose: checks the console's "today" model and turns it into the menu bar's rows (with the commands the console's modules
//          placed there, ACA-2856).
// Boundary: pure; refuses anything outside the shape (sizes, control characters, a path that is not the console's).
// Runtime: Electron main process.
// Governing contract: ACA-1201 (menu bar shows today's sessions and alerts); README "The launcher".

import { BridgeInputError } from "../bridges/bridge.kind.ts";
import type {
  TodayItem,
  TodayModel,
  TodaySection,
  TrayCommand,
  TrayEntry,
} from "../types/today.type.ts";
import { hasControlOrBackslash, safePath } from "./classify-link.function.ts";

export const MAX_SECTIONS = 4;
export const MAX_ITEMS = 8;
export const MAX_LABEL = 120;

/** The model that turns the menu bar and the shortcut off. */
export const LAUNCHER_OFF: TodayModel = Object.freeze({
  enabled: false,
  tooltip: "",
  sections: Object.freeze([]),
  openLauncher: "",
  openApp: "",
});

const KEY = "launcher.set_today";

function text(value: unknown, allowEmpty = false): string {
  if (typeof value !== "string" || value.length > MAX_LABEL || hasControlOrBackslash(value))
    throw new BridgeInputError(KEY);
  if (!allowEmpty && !value.trim()) throw new BridgeInputError(KEY);
  return value;
}

function item(raw: unknown): TodayItem {
  if (typeof raw !== "object" || raw === null) throw new BridgeInputError(KEY);
  const id = text(Reflect.get(raw, "id"));
  const label = text(Reflect.get(raw, "label"));
  const path: unknown = Reflect.get(raw, "path");
  if (typeof path !== "string" || !safePath(path)) throw new BridgeInputError(KEY);
  return { id, label, path };
}

function section(raw: unknown): TodaySection {
  if (typeof raw !== "object" || raw === null) throw new BridgeInputError(KEY);
  const items: unknown = Reflect.get(raw, "items");
  if (!Array.isArray(items) || items.length > MAX_ITEMS) throw new BridgeInputError(KEY);
  const empty: unknown = Reflect.get(raw, "empty");
  return {
    heading: text(Reflect.get(raw, "heading")),
    items: items.map(item),
    empty: empty === null || empty === undefined ? null : text(empty),
  };
}

/** The checked model; throws BridgeInputError (the call is refused, nothing changes). */
export function parseTodayModel(input: unknown): TodayModel {
  if (typeof input !== "object" || input === null) throw new BridgeInputError(KEY);
  const enabled: unknown = Reflect.get(input, "enabled");
  if (enabled === false) return LAUNCHER_OFF;
  if (enabled !== true) throw new BridgeInputError(KEY);
  const sections: unknown = Reflect.get(input, "sections");
  if (!Array.isArray(sections) || sections.length > MAX_SECTIONS) throw new BridgeInputError(KEY);
  return {
    enabled: true,
    tooltip: text(Reflect.get(input, "tooltip")),
    sections: sections.map(section),
    openLauncher: text(Reflect.get(input, "openLauncher")),
    openApp: text(Reflect.get(input, "openApp")),
  };
}

/**
 * The menu: "Open the launcher" (with its shortcut shown) and "Show Academorix" first, then each
 * section under its heading (its rows, or its empty note), separated by lines.
 */
export function trayEntries(model: TodayModel, commands: readonly TrayCommand[] = []): TrayEntry[] {
  if (!model.enabled) return [];
  const out: TrayEntry[] = [
    {
      kind: "item",
      id: "launcher",
      label: model.openLauncher,
      action: { kind: "palette" },
      shortcut: true,
    },
    { kind: "item", id: "show", label: model.openApp, action: { kind: "show" }, shortcut: false },
  ];
  // The commands the console's modules placed in the menu bar (today's schedule …), after "Show Academorix".
  for (const c of commands)
    out.push({
      kind: "item",
      id: `command:${c.id}`,
      label: c.label,
      action: { kind: "command", id: c.id },
      shortcut: false,
    });
  for (const s of model.sections) {
    out.push({ kind: "separator" }, { kind: "heading", label: s.heading });
    if (!s.items.length && s.empty) out.push({ kind: "note", label: s.empty });
    for (const i of s.items)
      out.push({
        kind: "item",
        id: `${s.heading}:${i.id}`,
        label: i.label,
        action: { kind: "navigate", path: i.path },
        shortcut: false,
      });
  }
  return out;
}
