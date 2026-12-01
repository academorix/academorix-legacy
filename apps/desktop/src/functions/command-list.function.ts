// Academorix file contract:
// Purpose: checks the command list the console's modules declare (`menu.set_commands`, ACA-2856): at most 80 items, labels
//          of at most 64 characters, ids of one shape that never name a shell item, placements and shortcuts only from
//          the shell's own lists, no field beyond the four; then turns the list into the rows of File (its "new" part),
//          Go, the menu bar (tray) and the Dock menu.
// Boundary: pure; throws BridgeInputError for anything outside the shape (the whole list is refused, nothing changes).
//           The page names a shortcut by its id; the accelerator comes from main's own table (COMMAND_ACCELERATORS), never
//           from the page. A command carries no URL, path or action: a click sends back only its id (`menu:command`).
//           The rules are the zod schema of the console's contract (@academorix/domain commands.ts
//           `nativeCommandListSchema`), written out here because main takes no dependency the box can't install: a parity
//           test runs both over the same inputs and needs the same answers.
// Runtime: Electron main process.
// Governing contract: ADR 0251 (generated bridge, allow-list); ACA-2856 threat model; README "The desktop layer".

import { BridgeInputError } from "../bridges/bridge.kind.ts";
import {
  COMMAND_ACCELERATORS,
  COMMAND_ID,
  COMMAND_PLACEMENTS,
  COMMAND_WHILE_TYPING,
  MAX_COMMAND_ID,
  MAX_COMMAND_LABEL,
  MAX_COMMANDS,
  PAGE_ITEMS,
  SHELL_ITEMS,
  TOP_MENUS,
} from "../constants/menu.constant.ts";
import type { CommandPlacement, CommandShortcutId, ShellCommand } from "../types/shell.type.ts";

export const SET_COMMANDS_KEY = "menu.set_commands";

/** The shortcut ids a command may name: exactly the keys of COMMAND_ACCELERATORS (a test keeps the two equal). */
export const COMMAND_SHORTCUT_IDS = ["palette", "create", "assistant"] as const;

/**
 * Ids a command may never take: every item, menu and tray row the shell owns (and the Tauri shell's own items), so a
 * command can never stand in for Settings, Sign out, Reload or Help.
 */
export const RESERVED_COMMAND_IDS: ReadonlySet<string> = new Set([
  ...Object.keys(PAGE_ITEMS),
  ...Object.keys(SHELL_ITEMS),
  ...Object.keys(TOP_MENUS),
  "menu-app",
  "launcher",
  "show",
  "tray-open",
  "schedule-window",
  "kiosk",
  "check-updates",
  "update-none",
  "mute-hour",
  "mute-day",
  "open-at-login",
]);

/** C0 and C1 controls, and the bidi marks, embeddings, overrides and isolates that could make a label read as another. */
function unsafeCharacter(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    code < 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

const characters = (value: string) => [...value].length;

const isRecord = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Exactly these own keys, nothing more (a URL, a path, an accelerator or an action is never taken). */
function onlyKeys(value: object, keys: readonly string[]): boolean {
  const own = Reflect.ownKeys(value);
  return own.length === keys.length && own.every((k) => typeof k === "string" && keys.includes(k));
}

/** A label: a word of the catalogue, trimmed, 1–64 characters, no control or bidi character, never a link. */
export function labelOk(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value === value.trim() &&
    characters(value) <= MAX_COMMAND_LABEL &&
    ![...value].some(unsafeCharacter) &&
    !value.includes("://")
  );
}

/** An id: the one shape, at most 40 characters, never an id the shell owns. */
export const commandIdOk = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= MAX_COMMAND_ID &&
  COMMAND_ID.test(value) &&
  !RESERVED_COMMAND_IDS.has(value);

const isPlacement = (value: unknown): value is CommandPlacement =>
  typeof value === "string" && COMMAND_PLACEMENTS.some((p) => p === value);

const isShortcut = (value: unknown): value is CommandShortcutId =>
  typeof value === "string" && COMMAND_SHORTCUT_IDS.some((s) => s === value);

function parseItem(raw: unknown): ShellCommand {
  if (!isRecord(raw) || !onlyKeys(raw, ["id", "label", "placement", "shortcut"]))
    throw new BridgeInputError(SET_COMMANDS_KEY);
  const id: unknown = Reflect.get(raw, "id");
  const label: unknown = Reflect.get(raw, "label");
  const placement: unknown = Reflect.get(raw, "placement");
  const shortcut: unknown = Reflect.get(raw, "shortcut");
  if (!commandIdOk(id) || !labelOk(label)) throw new BridgeInputError(SET_COMMANDS_KEY);
  if (
    !Array.isArray(placement) ||
    placement.length === 0 ||
    placement.length > COMMAND_PLACEMENTS.length
  )
    throw new BridgeInputError(SET_COMMANDS_KEY);
  const places: CommandPlacement[] = [];
  for (const p of placement) {
    if (!isPlacement(p) || places.includes(p)) throw new BridgeInputError(SET_COMMANDS_KEY);
    places.push(p);
  }
  if (shortcut !== null && !isShortcut(shortcut)) throw new BridgeInputError(SET_COMMANDS_KEY);
  return { id, label, placement: places, shortcut };
}

/** `menu.set_commands`: `{ items: [{ id, label, placement, shortcut }] }`, all or nothing. */
export function parseCommandList(input: unknown): ShellCommand[] {
  if (!isRecord(input) || !onlyKeys(input, ["items"])) throw new BridgeInputError(SET_COMMANDS_KEY);
  const items: unknown = Reflect.get(input, "items");
  if (!Array.isArray(items) || items.length > MAX_COMMANDS)
    throw new BridgeInputError(SET_COMMANDS_KEY);
  // An index walk, so a hole in the array is an item that is refused, never skipped.
  const out: ShellCommand[] = [];
  for (let i = 0; i < items.length; i++) out.push(parseItem(items[i]));
  const ids = new Set(out.map((c) => c.id));
  const shortcuts = out.flatMap((c) => (c.shortcut === null ? [] : [c.shortcut]));
  if (ids.size !== out.length || new Set(shortcuts).size !== shortcuts.length)
    throw new BridgeInputError(SET_COMMANDS_KEY);
  return out;
}

/** The commands placed in `placement`, in the console's order; none while nobody is signed in. */
export function placed(
  commands: readonly ShellCommand[],
  placement: CommandPlacement,
  signedIn: boolean,
): ShellCommand[] {
  if (!signedIn) return [];
  return commands.filter((c) => c.placement.includes(placement));
}

/**
 * A command's accelerator, from main's own table: none without a shortcut, and none while a text field has the focus
 * unless the table lets it fire there.
 */
export function commandAccelerator(
  shortcut: CommandShortcutId | null,
  typing: boolean,
): string | null {
  if (shortcut === null) return null;
  if (typing && !COMMAND_WHILE_TYPING.includes(shortcut)) return null;
  return COMMAND_ACCELERATORS[shortcut];
}

/** Whether a click on `id` is a listed command (signed in only): main then sends `menu:command` with the id alone. */
export const isListedCommand = (
  commands: readonly ShellCommand[],
  id: string,
  signedIn: boolean,
): boolean => signedIn && commands.some((c) => c.id === id);
