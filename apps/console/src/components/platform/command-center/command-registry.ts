import {
  nativeCommandListSchema,
  nativeCommands,
  type CommandDeclaration,
  type CommandShortcut,
  type NativeCommand,
} from "@academorix/domain";
import { isModuleKey, type ModuleKey } from "@academorix/api";

import { ASSISTANT_COMMANDS } from "../../dashboard/assistant/commands";
import { NAV_ITEMS } from "../../dashboard/nav";

import { COMMAND_CENTRE_COMMANDS } from "./commands";

/*
 * The one command registry (ACA-2856): every command a module declared with `defineCommand`, in
 * one list. The console's modules declare theirs in their entry of the module table
 * (`NavItem.commands` in components/dashboard/nav.ts, the console's module manifest until the
 * per-product manifests of ACA-2850); the shell's platform modules (the command centre, the
 * assistant) beside their code. A module adds a command by declaring it there: nothing here, and
 * nothing in the desktop shell, changes.
 *
 * The registry keeps the commands the person may use — the server's grants (the route gate) and the
 * academy's module flags (its Member Config), never a role name — and its localised list feeds the
 * ⌘K command centre, the keyboard-shortcuts sheet, the help centre's shortcuts article (a test keeps
 * the article in step) and, in the desktop app, the native menus (`menu.set_commands`).
 */

/** Every declared command: the shell's platform modules first, then the modules in the nav's order. */
export const COMMAND_DECLARATIONS: readonly CommandDeclaration[] = [
  ...COMMAND_CENTRE_COMMANDS,
  ...ASSISTANT_COMMANDS,
  ...NAV_ITEMS.flatMap((i) => i.commands ?? []),
];

/** What the person may open, from the server's answers (`useCanOpen`, `moduleOn`). */
export interface CommandAccess {
  /** The route gate: the person's grants at the active scope, and the build's module flags. */
  canOpen: (path: string) => boolean;
  /** The academy's module flag (its Member Config: plan entitlement and effective flags). */
  moduleOn: (key: ModuleKey) => boolean;
}

/**
 * The commands the person may use. A command's permission is a console route: the route gate
 * answers it from the server's grants. A flag that is not a module key keeps the command hidden.
 */
export function availableCommands(
  declarations: readonly CommandDeclaration[],
  access: CommandAccess,
): CommandDeclaration[] {
  return declarations.filter(
    (d) =>
      (d.permission === null || access.canOpen(d.permission)) &&
      (d.flag === null || (isModuleKey(d.flag) && access.moduleOn(d.flag))),
  );
}

/** A command in the person's words. */
export interface LocalisedCommand {
  declaration: CommandDeclaration;
  label: string;
}

/** Each command's label from the catalogues; a key with no message gives "" (and is never sent to the shell). */
export function localiseCommands(
  declarations: readonly CommandDeclaration[],
  t: { dynamic: (key: string, fallback: string) => string },
): LocalisedCommand[] {
  return declarations.map((declaration) => ({
    declaration,
    label: t.dynamic(declaration.labelKey, ""),
  }));
}

/**
 * The list the desktop shell builds its menus from: the native places only, in the person's words,
 * checked with the contract's zod schema before it leaves (main checks it again). A list the schema
 * refuses sends nothing new.
 */
export function desktopCommandList(commands: readonly LocalisedCommand[]): NativeCommand[] | null {
  const items = nativeCommands(commands);
  return nativeCommandListSchema.safeParse({ items }).success ? items : null;
}

/** Where a command's click goes, by id: the routes the modules declared (`opens`). */
export function commandRoutes(
  declarations: readonly CommandDeclaration[],
): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const d of declarations) if (d.opens !== null) out[d.id] = d.opens;
  return out;
}

/** One command row of the keyboard-shortcuts sheet (and of the help centre's article). */
export interface SheetCommand {
  id: string;
  /** The sheet's group: what starts something new is under "Go to", the rest under "General". */
  group: "general" | "navigation";
  shortcut: CommandShortcut;
  labelKey: string;
}

/** The commands placed in the shortcuts sheet that carry a shortcut, in the registry's order. */
export function sheetCommands(declarations: readonly CommandDeclaration[]): SheetCommand[] {
  return declarations.flatMap((d) =>
    d.placement.includes("shortcuts") && d.shortcut !== null
      ? [
          {
            id: d.id,
            group: d.placement.includes("file.new") ? "navigation" : "general",
            shortcut: d.shortcut,
            labelKey: d.labelKey,
          },
        ]
      : [],
  );
}

/** The commands placed in ⌘K, in the registry's order. */
export const launcherCommands = (
  commands: readonly LocalisedCommand[],
): readonly LocalisedCommand[] =>
  commands.filter((c) => c.declaration.placement.includes("launcher"));
