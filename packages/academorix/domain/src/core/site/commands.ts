import { z } from "../zod";

/*
 * Commands a module declares (ACA-2856; ACA-2850 rule 6: screens and commands mount through the
 * module's manifest). A module adds an item to the desktop app's menus, the menu bar, the Dock, the
 * ⌘K command centre and the keyboard-shortcuts sheet by declaring it here, with `defineCommand`, in
 * its manifest entry; no shell changes. Until the per-product manifests of ACA-2850 exist, a console
 * module's manifest is its entry in the console's module table (`components/dashboard/nav.ts`
 * `NavItem.commands`); the shell's platform modules (the command centre, the assistant) declare
 * theirs beside their code. The console collects them in one registry, keeps those the person may
 * use (the server's grants and the academy's flags, never a role name), shows each in its catalogue
 * words, and sends the desktop shell only the native part (`nativeCommandListSchema`).
 *
 * The desktop shell checks that list again in its main process (apps/desktop
 * `functions/command-list.function.ts`, the same rules: a test runs both over the same inputs), puts
 * each command only where it allows, takes the accelerator from its own table by shortcut id, and
 * answers a click with the id alone. No label carries personal data: it is a catalogue word.
 */

/**
 * Where a command shows. The first four are the desktop shell's native places (File's "new" part,
 * Go, the menu bar, the Dock menu); `launcher` is the ⌘K command centre and `shortcuts` the
 * keyboard-shortcuts sheet and the help centre's shortcuts article.
 */
export const COMMAND_PLACEMENTS = [
  "file.new",
  "go",
  "tray",
  "dock",
  "launcher",
  "shortcuts",
] as const;
export type CommandPlacement = (typeof COMMAND_PLACEMENTS)[number];

/** The places the desktop shell builds from `menu.set_commands`. */
export const NATIVE_PLACEMENTS = ["file.new", "go", "tray", "dock"] as const;
export type NativePlacement = (typeof NATIVE_PLACEMENTS)[number];

/**
 * The ids of the console's one shortcut table (`SHORTCUTS` in the console's command centre) a
 * command may carry. Never an accelerator: each app draws or binds the key from its own table.
 */
export const COMMAND_SHORTCUTS = [
  "palette",
  "quickSearch",
  "create",
  "assistant",
  "preferences",
] as const;
export type CommandShortcut = (typeof COMMAND_SHORTCUTS)[number];

/**
 * The shortcuts the desktop shell binds itself, as menu accelerators of its own table. The others
 * are the page's (`/`), or the shell's own items' (⌘, is Settings), and are never sent.
 */
export const NATIVE_SHORTCUTS = ["palette", "create", "assistant"] as const;
export type NativeShortcut = (typeof NATIVE_SHORTCUTS)[number];

/** The caps the desktop shell holds `menu.set_commands` to. */
export const MAX_COMMANDS = 80;
export const MAX_COMMAND_LABEL = 64;
export const MAX_COMMAND_ID = 40;
/** Lower-case words joined by single hyphens (`new-athlete`): never a colon, a dot or a space. */
export const COMMAND_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * Ids that name the desktop shell's own items (Settings, Sign in / out, Reload, Help …), its menus
 * and its menu bar rows: no command may take one. The shell refuses them too (a test keeps the two
 * lists the same).
 */
export const SHELL_ITEM_IDS = [
  "toggle-sidebar",
  "preferences",
  "shortcuts",
  "contact",
  "sign-in",
  "sign-out",
  "reload",
  "zoom-reset",
  "zoom-in",
  "zoom-out",
  "help-site",
  "whats-new",
  "privacy-policy",
  "terms",
  "show-welcome",
  "menu-file",
  "menu-edit",
  "menu-view",
  "menu-go",
  "menu-window",
  "menu-help",
  "menu-academies",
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
] as const;

/** Whether `id` names one of the desktop shell's own items. */
export const isShellItem = (id: string): boolean => SHELL_ITEM_IDS.some((s) => s === id);

/** A catalogue key: dotted words (`console.shortcuts.create`, `nav.item.reception`). */
const LABEL_KEY = /^[a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9-]+)+$/;
/** A console route: absolute, no host, query or fragment. */
const ROUTE = /^\/[a-z0-9\-/]*$/;

export interface CommandDeclaration {
  /** Stable; also the desktop menu item's id. */
  readonly id: string;
  /** The words, from the language catalogues (every language of the console). */
  readonly labelKey: string;
  /** Where it shows; at least one place. */
  readonly placement: readonly CommandPlacement[];
  /** An id of the console's shortcut table, or null. */
  readonly shortcut: CommandShortcut | null;
  /**
   * The console route whose permissions the command needs: the person's server-given grants decide
   * (the console's route gate, CONSOLE_AREAS in @academorix/iam). Null: any signed-in member.
   */
  readonly permission: string | null;
  /** The module flag (a key of MODULE_FLAGS in @academorix/api) that must be on; null for none. */
  readonly flag: string | null;
  /** The console route a click opens; null when the console runs the command itself by its id. */
  readonly opens: string | null;
}

export type CommandInput = Omit<CommandDeclaration, "opens"> & { readonly opens?: string | null };

/** Declare a command. Checks what types cannot, and returns it frozen. */
export function defineCommand(input: CommandInput): CommandDeclaration {
  const where = `command "${input.id}"`;
  if (input.id.length > MAX_COMMAND_ID || !COMMAND_ID.test(input.id))
    throw new Error(`${where}: the id is not lower-case words joined by hyphens (max 40)`);
  if (isShellItem(input.id))
    throw new Error(`${where}: the id names one of the desktop shell's own items`);
  if (!LABEL_KEY.test(input.labelKey))
    throw new Error(`${where}: labelKey "${input.labelKey}" is not a catalogue key`);
  if (input.placement.length === 0) throw new Error(`${where}: name at least one placement`);
  if (new Set(input.placement).size !== input.placement.length)
    throw new Error(`${where}: a placement is listed twice`);
  for (const route of [input.permission, input.opens ?? null])
    if (route !== null && !ROUTE.test(route))
      throw new Error(`${where}: "${route}" is not a console route`);
  if (input.flag !== null && !/^[a-z][a-zA-Z0-9.]*$/.test(input.flag))
    throw new Error(`${where}: flag "${input.flag}" is not a module key`);
  return Object.freeze({
    id: input.id,
    labelKey: input.labelKey,
    placement: Object.freeze([...input.placement]),
    shortcut: input.shortcut,
    permission: input.permission,
    flag: input.flag,
    opens: input.opens ?? null,
  });
}

/** A command as the desktop shell receives it: the native places only, in the person's words. */
export interface NativeCommand {
  id: string;
  label: string;
  placement: NativePlacement[];
  shortcut: NativeShortcut | null;
}

const isNative = (p: CommandPlacement): p is NativePlacement =>
  NATIVE_PLACEMENTS.some((n) => n === p);
const isNativeShortcut = (s: CommandShortcut): s is NativeShortcut =>
  NATIVE_SHORTCUTS.some((n) => n === s);

/** C0 and C1 controls, and the bidi marks, embeddings, overrides and isolates. */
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

/** A label the shell takes: trimmed, 1–64 characters, no control or bidi character, never a link. */
export const nativeLabelOk = (value: string): boolean =>
  value.trim().length > 0 &&
  value === value.trim() &&
  [...value].length <= MAX_COMMAND_LABEL &&
  ![...value].some(unsafeCharacter) &&
  !value.includes("://");

const unique = (list: readonly unknown[]) => new Set(list).size === list.length;

/** One item of `menu.set_commands`. */
export const nativeCommandSchema = z.strictObject({
  id: z.string().check(
    z.maxLength(MAX_COMMAND_ID),
    z.regex(COMMAND_ID),
    z.refine((id) => !isShellItem(id)),
  ),
  label: z.string().check(z.refine(nativeLabelOk)),
  placement: z
    .array(z.enum(NATIVE_PLACEMENTS))
    .check(z.minLength(1), z.maxLength(NATIVE_PLACEMENTS.length), z.refine(unique)),
  shortcut: z.nullable(z.enum(NATIVE_SHORTCUTS)),
});

/** `menu.set_commands`: at most 80 items, ids and shortcuts each once. */
export const nativeCommandListSchema = z.strictObject({
  items: z.array(nativeCommandSchema).check(
    z.maxLength(MAX_COMMANDS),
    z.refine((items) => unique(items.map((i) => i.id))),
    z.refine((items) => unique(items.flatMap((i) => (i.shortcut === null ? [] : [i.shortcut])))),
  ),
});

/**
 * The native part of a command list, in the given words: each command with a native place, those
 * places only, its shortcut only when the shell binds it. A command whose words would be refused
 * (empty, too long) is left out rather than failing the whole list; at most 80 are kept.
 */
export function nativeCommands(
  commands: readonly { declaration: CommandDeclaration; label: string }[],
): NativeCommand[] {
  const out: NativeCommand[] = [];
  for (const { declaration: d, label } of commands) {
    const placement = d.placement.filter(isNative);
    if (!placement.length || !nativeLabelOk(label) || out.length >= MAX_COMMANDS) continue;
    const shortcut = d.shortcut !== null && isNativeShortcut(d.shortcut) ? d.shortcut : null;
    out.push({ id: d.id, label, placement, shortcut });
  }
  return out;
}
