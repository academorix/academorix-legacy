// Academorix file contract:
// Purpose: the launcher from anywhere: a global shortcut that brings the app forward on the K1 palette, and the menu bar icon.
// Boundary: state and decisions over injected ports (globalShortcut, Tray, the main window); one palette, the console's.
// Runtime: Electron main process.
// Governing contract: ACA-1201 (K2), ACA-703 ruling (the shortcut opens the same K1 palette); README "The launcher".

import type { DesktopEvent } from "../bridges/generated/allow-list.constant.ts";
import type { TodayModel, TrayAction, TrayCommand, TrayEntry } from "../types/today.type.ts";
import { trayEntries } from "./today-model.function.ts";

/** ⌥ Space on a Mac (the board); Ctrl+Alt+Space elsewhere, where Alt+Space is the window menu. */
export const launcherAccelerator = (platform: string): string =>
  platform === "darwin" ? "Alt+Space" : "Control+Alt+Space";

/**
 * How long an event waits for a new window's console to listen. Past it the event is dropped, so a
 * palette never opens by surprise minutes later (after a sign-in, say).
 */
export const HOLD_MS = 30_000;

export interface LauncherPorts {
  platform: string;
  registerShortcut(accelerator: string, onPress: () => void): boolean;
  unregisterShortcut(accelerator: string): void;
  showTray(entries: readonly TrayEntry[], tooltip: string, accelerator: string): void;
  hideTray(): void;
  /** Restores, shows and focuses the main window (even from the background), or opens a new one. */
  reveal(): void;
  send(event: DesktopEvent, payload: unknown): void;
  /** Milliseconds, for the hold's expiry (Date.now in main). */
  now(): number;
  warn(message: string): void;
}

export interface Launcher {
  /**
   * Applies the console's latest model; returns whether the shortcut is held. The console sends an
   * enabled model only after it has subscribed to `desktop:palette` and `desktop:navigate`, so an
   * enabled model also delivers the event a new window was opened for.
   */
  setToday(model: TodayModel): { shortcut: boolean };
  /**
   * The commands the console's modules placed in the menu bar (`menu.set_commands`, checked); a menu bar that is shown
   * is drawn again with them. An empty list takes them away.
   */
  setCommands(commands: readonly TrayCommand[]): void;
  /** A row of the menu was clicked. */
  run(action: TrayAction): void;
  /**
   * The main window closed. On a Mac the app keeps running with the shortcut and the menu bar, so
   * the next palette or route waits for the new window's console instead of being sent to a page
   * that is still loading.
   */
  detach(): void;
  /** Sign-out or the app quits: icon and shortcut go, a waiting event is dropped, nothing stays shown. */
  clear(): void;
}

interface Held {
  event: DesktopEvent;
  payload: unknown;
  at: number;
}

export function createLauncher(ports: LauncherPorts): Launcher {
  const accelerator = launcherAccelerator(ports.platform);
  let holding = false;
  /** A console that sent an enabled model is subscribed in the main window. */
  let listening = false;
  let held: Held | null = null;
  /** The model the menu bar shows now (an enabled one), and the commands placed in it. */
  let shown: TodayModel | null = null;
  let commands: readonly TrayCommand[] = [];

  const deliver = (event: DesktopEvent, payload: unknown) => {
    ports.reveal();
    if (listening) {
      ports.send(event, payload);
      return;
    }
    // A new window is loading: the latest event waits for its console.
    held = { event, payload, at: ports.now() };
  };

  const flush = () => {
    const waiting = held;
    held = null;
    if (waiting && ports.now() - waiting.at <= HOLD_MS) ports.send(waiting.event, waiting.payload);
  };

  const openPalette = () => deliver("desktop:palette", null);

  const release = () => {
    if (holding) ports.unregisterShortcut(accelerator);
    holding = false;
  };

  return {
    setToday(model) {
      if (!model.enabled) {
        // The flag is off or the console left the signed-in shell: nothing listens for the launcher.
        // A waiting event stays (until it expires): the flag may still be loading in a new window.
        listening = false;
        shown = null;
        release();
        ports.hideTray();
        return { shortcut: false };
      }
      listening = true;
      if (!holding) {
        holding = ports.registerShortcut(accelerator, openPalette);
        // Another app holds the keys: the menu bar row still opens the launcher.
        if (!holding) ports.warn(`launcher: ${accelerator} is taken by another app`);
      }
      shown = model;
      ports.showTray(trayEntries(model, commands), model.tooltip, accelerator);
      flush();
      return { shortcut: holding };
    },
    setCommands(next) {
      commands = next;
      if (shown) ports.showTray(trayEntries(shown, commands), shown.tooltip, accelerator);
    },
    run(action) {
      if (action.kind === "palette") return openPalette();
      if (action.kind === "navigate") return deliver("desktop:navigate", { path: action.path });
      // A command: only its id goes back; the console runs it (or does nothing for an id it no longer has).
      if (action.kind === "command") return deliver("menu:command", action.id);
      ports.reveal();
    },
    detach() {
      listening = false;
    },
    clear() {
      listening = false;
      held = null;
      shown = null;
      commands = [];
      release();
      ports.hideTray();
    },
  };
}
