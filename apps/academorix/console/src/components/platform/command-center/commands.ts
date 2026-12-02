import { defineCommand, type CommandDeclaration } from "@academorix/domain";

/*
 * The command centre's own commands (ACA-2856): open it, and search. A platform module of the
 * console shell (it has no nav entry), so it declares them here, beside its code; the command
 * registry collects them with every module's (`command-registry.ts`). The console runs both by id
 * (`runMenuAction` opens the palette).
 */
export const COMMAND_CENTRE_COMMANDS: readonly CommandDeclaration[] = [
  defineCommand({
    id: "palette",
    labelKey: "console.shortcuts.palette",
    placement: ["go", "shortcuts"],
    shortcut: "palette",
    permission: null,
    flag: null,
  }),
  defineCommand({
    id: "search",
    labelKey: "console.shortcuts.search",
    placement: ["go", "shortcuts"],
    shortcut: "quickSearch",
    permission: null,
    flag: null,
  }),
];
