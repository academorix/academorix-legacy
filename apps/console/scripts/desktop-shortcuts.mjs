#!/usr/bin/env node
/*
 * Writes src-tauri/shortcuts.json: the native menus' accelerators, from the console's one
 * shortcut table (src/components/platform/command-center/shortcuts.ts). The desktop shell reads
 * the file at compile time and keeps no list of keys of its own. Run it after changing a
 * shortcut; scripts/__tests__/shortcuts.test.mjs fails while the file is stale.
 *
 *   node --experimental-transform-types --no-warnings scripts/desktop-shortcuts.mjs
 */
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { desktopShortcutsFile } from "../src/components/platform/command-center/shortcuts.ts";

export const SHORTCUTS_FILE = new URL("../src-tauri/shortcuts.json", import.meta.url);
export const shortcutsJson = () => `${JSON.stringify(desktopShortcutsFile(), null, 2)}\n`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  writeFileSync(SHORTCUTS_FILE, shortcutsJson());
