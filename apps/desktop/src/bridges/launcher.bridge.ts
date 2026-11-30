// Academorix file contract:
// Purpose: the console's half of the launcher: it sends today's model (sessions, alerts, words) for the menu bar.
// Boundary: main window only; the model is checked (functions/today-model) and held in memory only, never on disk.
// Runtime: Electron main process.
// Governing contract: ACA-1201 (K2); README "The launcher"; AGENTS.md PII row.

import type { Launcher } from "../functions/launcher.function.ts";
import { parseTodayModel } from "../functions/today-model.function.ts";
import { defineBridge, type RegisteredBridge } from "./bridge.kind.ts";

export function launcherBridges(launcher: Pick<Launcher, "setToday">): RegisteredBridge[] {
  return [
    defineBridge({
      key: "launcher.set_today",
      windows: ["main"],
      parse: parseTodayModel,
      handle: (model) => launcher.setToday(model),
    }),
  ];
}
