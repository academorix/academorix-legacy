import { defineCommand, type CommandDeclaration } from "@academorix/domain";

/*
 * The assistant's command (ACA-2856): open or close the assistant panel. A platform module of the
 * console shell (Academorix AI has no pages), so it declares it here, beside its code; the command
 * registry collects it with every module's. The console runs it by id (the shell's
 * `assistant` action).
 */
export const ASSISTANT_COMMANDS: readonly CommandDeclaration[] = [
  defineCommand({
    id: "assistant",
    labelKey: "console.shortcuts.assistant",
    placement: ["go", "launcher", "shortcuts"],
    shortcut: "assistant",
    permission: null,
    flag: null,
  }),
];
