/*
 * The desktop app's link to its Rust shell (backlog 3D.3). Tauri's `withGlobalTauri` puts
 * `__TAURI__` on the page; in a browser there is none and every function here is a no-op.
 *
 * The shell (src-tauri/src/shell.rs) owns deep links and the updater. It tells the page two
 * things by event and answers two commands:
 *
 *   desktop:navigate      payload: an in-app path ("/people/athletes/ath_1?workspace=elite")
 *   desktop:update-ready  payload: the version that can be installed
 *   desktop_ready         the page is listening; returns what arrived before it was
 *   install_update        download, install, restart
 *
 * A path is checked again here: the page only ever navigates to one of its own routes.
 */
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
type Listen = (event: string, handler: (e: { payload: unknown }) => void) => Promise<() => void>;
interface TauriGlobal {
  core?: { invoke?: Invoke };
  event?: { listen?: Listen };
}

const tauri = (): TauriGlobal | undefined => (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__;

/** Whether the console runs inside the desktop shell. */
export const isDesktopShell = (): boolean => typeof tauri()?.core?.invoke === "function";

/** A same-app path: "/x" yes; "//host", "\\x", control characters and "https://…" no. */
export function isInAppPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  if (!value.startsWith("/") || value.startsWith("//")) return false;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c === 0x5c || c < 0x20 || c === 0x7f) return false;
  }
  return true;
}

export interface DesktopShellHandlers {
  /** Open an in-app path (a deep link or a console link). */
  navigate: (path: string) => void;
  /** A newer version is ready to install. */
  updateReady: (version: string) => void;
}

/** Subscribe to the shell, then collect what arrived before the page was listening. */
export async function installDesktopShell(handlers: DesktopShellHandlers): Promise<void> {
  const invoke = tauri()?.core?.invoke;
  const listen = tauri()?.event?.listen;
  if (!invoke || !listen) return;

  await listen("desktop:navigate", (e) => {
    if (isInAppPath(e.payload)) handlers.navigate(e.payload);
  });
  await listen("desktop:update-ready", (e) => {
    if (typeof e.payload === "string" && e.payload) handlers.updateReady(e.payload);
  });

  const state = (await invoke("desktop_ready")) as { navigate?: unknown; update?: unknown } | null;
  if (Array.isArray(state?.navigate)) {
    for (const path of state.navigate) if (isInAppPath(path)) handlers.navigate(path);
  }
  if (typeof state?.update === "string" && state.update) handlers.updateReady(state.update);
}

/** Download the staged update, install it and restart. Rejects with "update_failed" / "no_update". */
export async function installUpdate(): Promise<void> {
  const invoke = tauri()?.core?.invoke;
  if (!invoke) throw new Error("no_update");
  await invoke("install_update");
}

/**
 * Call one of the shell's own commands (`open_kiosk`, `set_kiosk_locked` …). Resolves to
 * `false` in a browser, where there is no shell and nothing to do; rejects with the shell's
 * error text when the command fails.
 */
export async function invokeDesktop(cmd: string, args?: Record<string, unknown>): Promise<boolean> {
  const invoke = tauri()?.core?.invoke;
  if (!invoke) return false;
  await invoke(cmd, args);
  return true;
}
