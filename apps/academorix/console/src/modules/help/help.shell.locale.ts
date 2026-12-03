/**
 * The console help shell's locale namespace (ADR 0084 sections 2 and 10.1; ACA-3739, board "Panels").
 *
 * The words the help panel, the keyboard shortcuts sheet and the "What's new" dialog gained for board
 * parity: the panel's "Search help" field, its "Ask the Assistant how" row and its foot ("Keyboard
 * shortcuts", "What's new" with its count); the sheet's group titles (Anywhere, Go to, Lists, Drawers)
 * and its browser-keys line; the dialog's release day, "New" chip, "Show me" / "Try it" links and "All
 * changes". Words in `apps/academorix/console/assets/lang/<locale>/help.shell.json` (English and Arabic
 * first-hand, the other thirteen catalogues machine-drafted); they never lived in the flat catalogue.
 * Code reads them by their dotted keys under `movedFrom` (`console.helpShell.<path>`), as the console's
 * catalogue loader (`src/build/catalog-modules.plugin.ts`) adds them back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `help.shell` namespace: help panel, shortcuts sheet and What's new words, console and desktop app. */
export const helpShellLocale = defineLocaleNamespace({
  id: "help.shell",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.helpShell",
});
