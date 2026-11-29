// Academorix file contract:
// Purpose: the events main may send to a page, each to the windows named here only.
// Boundary: declarations only; scripts/gen-bridge.mjs writes them into the preload's allow-list and the console client.
// Runtime: Electron main process.
// Governing contract: README "The bridge" (events), plan §1.1 (events become allow-listed names).

import { defineEvent } from "./bridge.kind.ts";

/** Open the K1 command palette (the global shortcut, the menu bar's "Open the launcher"). */
export const PALETTE_EVENT = defineEvent({ name: "desktop:palette", windows: ["main"] });

/** Show a console route (`{ path }`): a console link followed in the window, a menu bar row. */
export const NAVIGATE_EVENT = defineEvent({ name: "desktop:navigate", windows: ["main"] });
