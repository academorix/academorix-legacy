/*
 * The console's extra windows (backlog 3D.7): the front-desk check-in station and the schedule
 * beside it. In the desktop app they are real windows (src-tauri/src/kiosk.rs); in a browser
 * the station is a full page and the schedule opens in a named tab, so the front desk works the
 * same everywhere. Every function resolves once the window is requested and rejects when it
 * could not be opened.
 */
import { invokeDesktop, isDesktopShell } from "./desktop-shell";

export const KIOSK_PATH = "/front-desk/kiosk";
export const SCHEDULE_WINDOW_PATH = "/schedule/calendar";
const SCHEDULE_TAB = "academorix-schedule";

/** Opens the fullscreen check-in station: its own window on the desktop, the page in a browser. */
export async function openKiosk(navigate: (path: string) => void): Promise<void> {
  if (await invokeDesktop("open_kiosk")) return;
  navigate(KIOSK_PATH);
}

/** Opens the schedule beside the front desk: its own window on the desktop, a named tab in a browser. */
export async function openScheduleWindow(): Promise<void> {
  if (await invokeDesktop("open_schedule_window")) return;
  window.open(SCHEDULE_WINDOW_PATH, SCHEDULE_TAB);
}

/** The station reports its lock state so a locked window cannot be closed from the keyboard. */
export async function setKioskLocked(locked: boolean): Promise<void> {
  await invokeDesktop("set_kiosk_locked", { locked });
}

/**
 * Closes the station (desktop) or leaves it for `to` (browser). Call it only once unlocked.
 * `to` is an in-app path; the desktop window just closes.
 */
export async function exitKiosk(
  navigate: (path: string) => void,
  to = "/front-desk",
): Promise<void> {
  if (await invokeDesktop("exit_kiosk")) return;
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
  navigate(to);
}

/** Browser fullscreen (the desktop window is already fullscreen). False when there is nothing to toggle. */
export const canToggleFullscreen = (): boolean =>
  !isDesktopShell() && document.fullscreenEnabled === true;

export async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}
