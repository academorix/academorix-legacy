/*
 * The desktop shell's seam (docs/adr/0021). The console is one codebase: the web build and the
 * Tauri build differ only in what this module answers.
 *
 *   IS_DESKTOP_BUILD  a build-time constant (`VITE_TARGET=desktop`, set by `pnpm build:desktop`),
 *                     so the web bundle drops every desktop branch and never ships the Tauri API.
 *   isDesktop()       also true at run time: the page really runs inside the Tauri webview.
 *
 * Everything native goes through `invoke` (our own commands, each one listed in
 * `src-tauri/build.rs` and allowed per window in `capabilities/`) or `listen` (events the Rust
 * side emits). Screens never import `@tauri-apps/api` themselves.
 */

/** Replaced by `define` in vite.config.ts (`VITE_TARGET=desktop`); absent under the Node test runner. */
declare const __DESKTOP__: boolean | undefined;

/**
 * Whether this bundle was built for the desktop app. A literal in the build (so the web bundle
 * drops every desktop branch, and with it the Tauri API chunk); false when the constant is absent.
 */
export const IS_DESKTOP_BUILD: boolean = typeof __DESKTOP__ !== "undefined" && __DESKTOP__;

/** True inside the Tauri webview of a desktop build. */
export function isDesktop(): boolean {
  return IS_DESKTOP_BUILD && typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** The web console's origin: where the system browser signs in, and what an https link must match. */
export const CONSOLE_ORIGIN: string | null = (() => {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const raw = env?.VITE_CONSOLE_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
})();

/** The desktop app's OS family, for words that differ ("Dock" vs "taskbar") and menu layout. */
export function desktopOs(): "macos" | "windows" | "linux" {
  const p = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/Mac/i.test(p)) return "macos";
  if (/Windows/i.test(p)) return "windows";
  return "linux";
}

/** Run one of our Rust commands. Rejects with the command's own message string. */
export async function invoke<T = void>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!IS_DESKTOP_BUILD) throw new Error("Not running in the desktop app.");
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  return tauriInvoke<T>(command, args);
}

/** Subscribe to an event the Rust side emits. Resolves to the unsubscribe function. */
export async function listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  if (!IS_DESKTOP_BUILD) return () => {};
  const { listen: tauriListen } = await import("@tauri-apps/api/event");
  return tauriListen<T>(event, (e) => handler(e.payload));
}

/** The label of this webview's window (`main`, `kiosk`), as set in `src-tauri`. */
export async function windowLabel(): Promise<string> {
  if (!IS_DESKTOP_BUILD) return "main";
  const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  return getCurrentWebviewWindow().label;
}

/** The desktop capabilities the shell reports to analytics and support (no personal data). */
export interface DesktopInfo {
  /** The app's own version (the console release it was built from). */
  version: string;
  /** `macos` · `windows` · `linux`. */
  os: "macos" | "windows" | "linux";
}

/** The app version from the Rust side (`tauri.conf.json` version, tied to the console release). */
export async function desktopInfo(): Promise<DesktopInfo> {
  const version = await invoke<string>("app_version");
  return { version, os: desktopOs() };
}
