// Academorix file contract:
// Purpose: the launcher from anywhere: a global shortcut that brings the app forward on the K1 palette, and the menu bar icon.
// Boundary: state and decisions over injected ports (globalShortcut, Tray, the main window); one palette, the console's.
// Runtime: Electron main process.
// Governing contract: ACA-1201 (K2), ACA-703 ruling (the shortcut opens the same K1 palette); README "The launcher".

import type { DesktopEvent } from "../bridges/generated/allow-list.constant.ts";
import type { TodayModel, TrayAction, TrayEntry } from "../types/today.type.ts";
import { trayEntries } from "./today-model.function.ts";

/** ⌥ Space on a Mac (the board); Ctrl+Alt+Space elsewhere, where Alt+Space is the window menu. */
export const launcherAccelerator = (platform: string): string =>
  platform === "darwin" ? "Alt+Space" : "Control+Alt+Space";

export interface LauncherPorts {
  platform: string;
  registerShortcut(accelerator: string, onPress: () => void): boolean;
  unregisterShortcut(accelerator: string): void;
  showTray(entries: readonly TrayEntry[], tooltip: string, accelerator: string): void;
  hideTray(): void;
  /** Restores, shows and focuses the main window (even from the background). */
  reveal(): void;
  send(event: DesktopEvent, payload: unknown): void;
  warn(message: string): void;
}

export interface Launcher {
  /** Applies the console's latest model; returns whether the shortcut is held. */
  setToday(model: TodayModel): { shortcut: boolean };
  /** A row of the menu was clicked. */
  run(action: TrayAction): void;
  /** Sign-out, the window closed or the app quits: icon and shortcut go, nothing stays shown. */
  clear(): void;
}

export function createLauncher(ports: LauncherPorts): Launcher {
  const accelerator = launcherAccelerator(ports.platform);
  let holding = false;

  const openPalette = () => {
    ports.reveal();
    ports.send("desktop:palette", null);
  };

  const release = () => {
    if (holding) ports.unregisterShortcut(accelerator);
    holding = false;
  };

  return {
    setToday(model) {
      if (!model.enabled) {
        release();
        ports.hideTray();
        return { shortcut: false };
      }
      if (!holding) {
        holding = ports.registerShortcut(accelerator, openPalette);
        // Another app holds the keys: the menu bar row still opens the launcher.
        if (!holding) ports.warn(`launcher: ${accelerator} is taken by another app`);
      }
      ports.showTray(trayEntries(model), model.tooltip, accelerator);
      return { shortcut: holding };
    },
    run(action) {
      if (action.kind === "palette") return openPalette();
      ports.reveal();
      if (action.kind === "navigate") ports.send("desktop:navigate", { path: action.path });
    },
    clear() {
      release();
      ports.hideTray();
    },
  };
}
